import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { RoundCatalog } from '../model/catalog.js';
import { RoundShelf } from '../protocol/session.js';
import { RoundError } from '../protocol/contract.js';
import { WebAssets } from './assets.js';
import { roundPage, routeHome } from './pages.js';
import { receiptPage } from './receipts.js';
import { dutySheet, projectHistory } from '../protocol/receipt.js';
import { readState } from '../protocol/reconcile.js';

function reply(response, code, type, data, head = false) {
  response.writeHead(code, {
    'Content-Type': type + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(data)
  });
  response.end(head ? undefined : data);
}

async function bodyOf(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new RoundError(415, 'json', '请使用 JSON 请求');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16384) throw new RoundError(413, 'size', '读数记录过长');
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString());
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new RoundError(400, 'body', '请求缺少有效的读数对象');
  }
}

function apiAction(parts, session, body) {
  if (parts.length === 5 && parts[3] === 'area') {
    return session.accept(parts[4], body, Date.now());
  }
  if (parts.length === 4 && parts[3] === 'handoff') {
    return session.handoff(body.revisions, Date.now());
  }
  throw new RoundError(404, 'endpoint', '找不到此单据操作');
}

export async function createApp(options = {}) {
  const fixture = new URL('../sample/rounds.json', import.meta.url);
  const catalog = new RoundCatalog(JSON.parse(await readFile(fixture, 'utf8')));
  const shelf = new RoundShelf(catalog, options.shelf);
  const assets = await WebAssets.open(options.assets);
  async function handle(request, response) {
    const url = new URL(request.url, 'http://127.0.0.1');
    const parts = url.pathname.split('/').filter(Boolean);
    const head = request.method === 'HEAD';
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method === 'GET' || head) {
      if (parts[0] === 'assets' && await assets.serve(url, request, response)) return;
      if (!parts.length) {
        return reply(response, 200, 'text/html', routeHome(catalog, assets.base), head);
      }
      if (!head && url.pathname === '/begin') {
        const session = shelf.begin(url.searchParams.get('route'), url.searchParams.get('profile') || 'field');
        response.writeHead(303, { Location: '/round/' + session.id, 'Cache-Control': 'no-store' });
        return response.end();
      }
      if (parts.length === 2 && parts[0] === 'round') {
        const session = shelf.require(parts[1]);
        const markup = session.receipt
          ? receiptPage(session.receipt, assets.base, projectHistory(session))
          : roundPage(session.view(), assets.base);
        return reply(response, 200, 'text/html', markup, head);
      }
      if (parts.length === 3 && parts[0] === 'round' && parts[2] === 'duties.txt') {
        const session = shelf.require(parts[1]);
        if (!session.receipt) throw new RoundError(409, 'unsealed', '确认交班后才能下载派工');
        response.setHeader('Content-Disposition', 'attachment; filename="' + session.receipt.number + '.txt"');
        return reply(response, 200, 'text/plain', dutySheet(session.receipt), head);
      }
      if (parts.length === 4 && parts[0] === 'api' && parts[1] === 'round' && parts[3] === 'history') {
        const session = shelf.require(parts[2]);
        return reply(response, 200, 'application/json', JSON.stringify(session.history), head);
      }
      if (parts.length === 4 && parts[0] === 'api' && parts[1] === 'round' && parts[3] === 'state') {
        const session = shelf.require(parts[2]);
        return reply(response, 200, 'application/json', JSON.stringify(readState(session)), head);
      }
    } else if (request.method === 'POST' && parts[0] === 'api' && parts[1] === 'round') {
      const body = await bodyOf(request);
      const result = apiAction(parts, shelf.require(parts[2]), body);
      return reply(response, 200, 'application/json', JSON.stringify(result));
    } else {
      throw new RoundError(405, 'method', '此入口不接收该方法');
    }
    throw new RoundError(404, 'page', '未找到巡检页面');
  }
  const server = http.createServer((request, response) => {
    handle(request, response).catch(error => {
      if (response.headersSent) return response.destroy();
      const known = error instanceof RoundError;
      if (!known) console.error(error);
      reply(response, known ? error.status : 500, 'application/json', JSON.stringify({
        code: known ? error.code : 'internal',
        message: known ? error.message : '本机服务无法完成请求'
      }));
    });
  });
  return server;
}

export async function listenLocal(port = 4173, options) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('本机端口无效');
  const server = await createApp(options);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await listenLocal(Number(process.env.PORT ?? 4173));
  console.log('HydrateLens http://127.0.0.1:' + server.address().port);
}
