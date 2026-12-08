import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const DEFAULT_ROOT = fileURLToPath(new URL('../dist/', import.meta.url));
const MIME = new Map([
  ['js', 'text/javascript; charset=utf-8'],
  ['css', 'text/css; charset=utf-8']
]);

export class WebAssets {
  static async open(root = DEFAULT_ROOT) {
    let manifest;
    try {
      manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
    } catch {
      throw new Error('缺少可用的浏览器构建，请先执行 npm run build');
    }
    if (!/^[a-f0-9]{16}$/.test(manifest.build) || !Array.isArray(manifest.files)) {
      throw new Error('构建清单无效，请重新构建');
    }
    return new WebAssets(root, manifest);
  }

  constructor(root, manifest) {
    this.root = join(root, manifest.build);
    this.base = '/assets/' + manifest.build;
    this.files = new Map(manifest.files.map(file => [file.path, file]));
  }

  async serve(url, request, response) {
    const prefix = this.base + '/';
    if (!url.pathname.startsWith(prefix)) return false;
    const entry = this.files.get(url.pathname.slice(prefix.length));
    if (!entry) return false;
    const etag = '"' + entry.sha256 + '"';
    response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    response.setHeader('ETag', etag);
    if (request.headers['if-none-match'] === etag) {
      response.writeHead(304);
      response.end();
      return true;
    }
    const kind = entry.path.split('.').pop();
    response.setHeader('Content-Type', MIME.get(kind));
    if (entry.path.startsWith('islands/') && url.searchParams.get('pace') === '650') {
      await sleep(650);
    }
    const path = join(this.root, entry.path);
    if (request.method === 'HEAD') {
      response.setHeader('Content-Length', (await stat(path)).size);
      response.end();
      return true;
    }
    const content = await readFile(path);
    response.setHeader('Content-Length', content.length);
    response.end(content);
    return true;
  }
}
