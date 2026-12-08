import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { listenLocal } from '../ssr/server.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const evidence = process.argv[2];
const paths = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
].filter(Boolean);

async function discover() {
  for (const path of paths) {
    try {
      await access(path);
      return path;
    } catch {
      if (process.env.CHROME_PATH) throw new Error('CHROME_PATH is not readable');
    }
  }
  throw new Error('Set CHROME_PATH to the local Chrome or Edge executable');
}

async function eventually(label, condition, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const result = await condition();
    if (result) return result;
    await delay(24);
  }
  throw new Error('Timed out: ' + label);
}

class Browser {
  constructor(socket) {
    this.socket = socket;
    this.serial = 0;
    this.pending = new Map();
    this.events = [];
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (!message.id) {
        this.events.push(message);
        return;
      }
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
    socket.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error('Chromium connection closed'));
      }
      this.pending.clear();
    });
  }

  command(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.serial;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('No Chromium reply for ' + method));
      }, 8000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.command('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }

  async click(selector) {
    const script = "(() => {const b = document.querySelector(" + JSON.stringify(selector)
      + ").getBoundingClientRect(); return {x:b.left+b.width/2,y:b.top+b.height/2};})()";
    const point = await this.evaluate(script);
    await this.command('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
    await this.command('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
  }

  async navigate(url) {
    const id = (await this.command('Page.navigate', { url })).loaderId;
    await eventually('page load', () => this.events.some(event =>
      event.method === 'Page.lifecycleEvent' && event.params.name === 'load' && event.params.loaderId === id));
  }
}

async function connect(profile) {
  const port = await eventually('DevTools port', async () => {
    try {
      const value = await readFile(join(profile, 'DevToolsActivePort'), 'utf8');
      return Number(value.split('\n')[0]);
    } catch {
      return false;
    }
  });
  const debug = 'http://127.0.0.1:' + port;
  const metadata = await (await fetch(debug + '/json/version')).json();
  const tabs = await (await fetch(debug + '/json/list')).json();
  const socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
  await eventually('DevTools WebSocket', () => socket.readyState === WebSocket.OPEN);
  return { browser: new Browser(socket), metadata };
}

async function runBrowser() {
  const exe = await discover();
  const profile = await mkdtemp(join(root, '.browser-'));
  const server = await listenLocal(0);
  const host = 'http://127.0.0.1:' + server.address().port;
  const process = spawn(exe, [
    '--headless=new', '--user-data-dir=' + profile, '--remote-debugging-port=0',
    '--disable-background-networking', '--no-first-run', '--no-default-browser-check', 'about:blank'
  ], { windowsHide: true, stdio: 'ignore' });
  let browser;
  try {
    const connected = await connect(profile);
    browser = connected.browser;
    await browser.command('Page.enable');
    await browser.command('Page.setLifecycleEventsEnabled', { enabled: true });
    await browser.command('Runtime.enable');
    await browser.command('Network.enable');
    await browser.command('Network.setCacheDisabled', { cacheDisabled: true });
    await browser.command('Emulation.setDeviceMetricsOverride', {
      width: 1200, height: 720, deviceScaleFactor: 1, mobile: false
    });

    const begin = profile => host + '/begin?route=gallery&profile=' + profile;
    await browser.command('Emulation.setScriptExecutionDisabled', { value: true });
    await browser.navigate(begin('field'));
    const ssr = await browser.evaluate("({reading:document.querySelector('[data-reading]').textContent, ready:!document.querySelector('[data-submit]').disabled, runtime:!!window.hydrateLens})");
    assert.deepEqual(ssr, { reading: '11 人', ready: false, runtime: false });
    await browser.command('Emulation.setScriptExecutionDisabled', { value: false });

    await browser.navigate(begin('training'));
    const report = () => browser.evaluate('window.hydrateLens?.report()');
    await eventually('foyer in import', () => browser.evaluate("document.querySelector('#stop-foyer').dataset.phase === 'loading'"));
    await browser.click('#stop-foyer [data-key="up"]');
    await eventually('queued input', async () => (await report())?.inputs.pending === 1);
    assert.equal(await browser.evaluate("document.querySelector('#stop-foyer [data-reading]').textContent"), '11 人');

    const cold = await eventually('first paint and editor bind', async () => {
      const state = await report();
      if (state?.browser.fcp !== null && state?.areas[0].confirmed !== null) return state;
    });
    const foothold = cold.areas[0];
    const editors = data => data.browser.files.filter(file => /^islands\/(count|check|grade)\.js$/.test(file.path));
    assert.deepEqual(editors(cold).map(file => file.path), ['islands/count.js']);
    assert.ok(editors(cold)[0].transfer > 0);
    assert.ok(foothold.confirmed > cold.browser.fcp);
    assert.ok(foothold.bindMs >= 500);
    assert.equal(cold.review.ready, false);
    assert.equal(foothold.replay, 1);
    assert.equal(cold.review.records.foyer.value, 12);
    await browser.click('#stop-foyer [data-key="up"]');
    await eventually('live use', async () => (await report()).review.records.foyer.value === 13);

    async function advance(id) {
      await browser.evaluate('document.querySelector("#stop-' + id + '").scrollIntoView({block:"center"})');
      await eventually(id + ' bound', async () => (await report()).areas.find(row => row.id === id).confirmed !== null);
    }
    await advance('paper');
    await advance('aisle');
    await advance('annex');
    const reviewed = await eventually('synced handoff', async () => {
      const state = await report();
      return state.review.ready && await browser.evaluate("!document.querySelector('[data-submit]').disabled") ? state : false;
    });
    assert.equal(editors(reviewed).filter(file => file.path === 'islands/count.js').length, 1);
    assert.ok(reviewed.boundaries.reused.includes('annex'));
    assert.equal(reviewed.review.records.foyer.replayed, 1);
    assert.equal(reviewed.review.records.foyer.actions, 2);

    await browser.evaluate("document.querySelector('#experiment').open = true; document.querySelector('[data-save-sample]').click()");
    await eventually('input evidence and timeline', () => browser.evaluate(
      "document.querySelectorAll('[data-action-rows] tr').length === 2 && document.querySelectorAll('[data-trace] .trace-lane').length === 4"));
    assert.equal(await browser.evaluate("document.querySelector('[data-round-progress] progress').value"), 3);
    await browser.command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: profile });
    await browser.evaluate("document.querySelector('[data-export-experiment]').click()");
    const exportFile = 'hydrate-lens-gallery-' + (reviewed.round.slice(0, 8)) + '.json';
    const exported = await eventually('downloaded experiment evidence', async () => {
      try {
        return JSON.parse(await readFile(join(profile, exportFile), 'utf8'));
      } catch {
        return false;
      }
    });
    assert.equal(exported.format, 'hydratelens-experiment-v1');
    assert.equal(exported.takeover.summary.replay, 1);
    assert.equal(exported.sample.route, 'gallery');
    await browser.evaluate("document.querySelector('[data-sync-inspector]').open = true; document.querySelector('[data-sync-inspector] button').click()");
    await eventually('service state aligned', () => browser.evaluate("document.querySelector('[data-inspection-status]').textContent.includes('一致')"));
    await browser.evaluate("document.querySelector('[data-submit]').click()");
    await eventually('browser seal', async () => (await report()).closed);
    const sealed = await report();
    const roundUrl = await browser.evaluate('location.href');
    const sheetResponse = await fetch(roundUrl + '/duties.txt');
    assert.equal(sheetResponse.status, 200);
    const sheet = await sheetResponse.text();
    assert.match(sheet, /安排分流，当前13 人/);
    assert.equal(await browser.evaluate("document.querySelector('#stop-foyer fieldset').disabled"), true);
    assert.match(await (await fetch(roundUrl)).text(), /已交班/);

    await browser.navigate(begin('field'));
    const fast = await eventually('field first stop', async () => {
      const state = await report();
      if (state?.browser.fcp !== null && state?.areas[0].confirmed !== null) return state;
    });
    await browser.evaluate("document.querySelector('#experiment').open = true");
    await eventually('comparison sample visible', () => browser.evaluate("document.querySelector('[data-comparison]').textContent.includes('training')"));
    const tell = await browser.evaluate("document.querySelector('[data-comparison]').textContent");
    const localRequests = browser.events.filter(item => item.method === 'Network.requestWillBeSent')
      .map(({ params }) => ({ method: params.request.method, url: params.request.url, type: params.type }))
      .filter(item => item.url.startsWith(host + '/'));
    const errors = browser.events.filter(item => item.method === 'Runtime.exceptionThrown');
    assert.deepEqual(errors, []);
    return {
      executable: exe,
      browser: connected.metadata.Browser,
      userAgent: connected.metadata['User-Agent'],
      viewport: { width: 1200, height: 720, scale: 1 },
      origin: host,
      conditions: { cacheDisabled: true, noScript: ssr },
      trainingInitial: cold,
      trainingReady: reviewed,
      trainingSealed: { closed: sealed.closed, readback: sealed.review.records, sheet },
      fieldInitial: fast,
      comparison: tell,
      exportedEvidence: { format: exported.format, replayed: exported.takeover.summary.replay, entries: exported.traffic.entries.length },
      localRequests,
      checks: 5,
      scenarioGroups: ['SSR without JavaScript', 'cold visible boundary and queued click',
        'live click and same-kind module reuse', 'server state, handoff and duty sheet',
        'compare browser observations across both profiles']
    };
  } finally {
    if (browser) {
      await browser.command('Browser.close').catch(() => {});
      browser.socket.close();
    }
    if (process.exitCode === null && process.signalCode === null) {
      const exited = once(process, 'exit');
      if (!process.killed) process.kill();
      await exited;
    }
    await new Promise(resolve => server.close(resolve));
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  }
}

const result = await runBrowser();
if (evidence) await writeFile(resolve(evidence), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({
  browser: result.browser,
  origin: result.origin,
  scenarios: result.checks,
  coldFcp: result.trainingInitial.browser.fcp,
  coldFirstConfirmed: result.trainingInitial.areas[0].confirmed,
  delayedEditor: result.trainingInitial.browser.files.find(file => file.path === 'islands/count.js'),
  fieldFcp: result.fieldInitial.browser.fcp,
  fieldFirstConfirmed: result.fieldInitial.areas[0].confirmed,
  replay: result.trainingReady.inputs.replay,
  live: result.trainingReady.inputs.live,
  sealed: result.trainingSealed.closed
}));
