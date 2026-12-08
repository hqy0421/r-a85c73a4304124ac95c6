import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const entries = [
  'model/readings.js', 'model/dispatch.js', 'model/route-progress.js',
  'protocol/channel.js', 'protocol/contract.js', 'protocol/reconcile.js', 'ssr/field.css'
];
for (const dir of ['runtime', 'replay', 'islands', 'observatory']) {
  for (const name of await readdir(join(root, dir))) {
    if (name.endsWith('.js')) entries.push(dir + '/' + name);
  }
}
const files = [];
const buffers = new Map();
for (const path of entries.sort()) {
  const bytes = await readFile(join(root, path));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  files.push({ path, bytes: bytes.length, sha256 });
  buffers.set(path, bytes);
}
const build = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16);
const output = join(root, 'dist');
for (const [path, bytes] of buffers) {
  const target = join(output, build, path);
  await mkdir(join(target, '..'), { recursive: true });
  await writeFile(target, bytes);
}
const pending = join(output, 'manifest-' + process.pid + '.json');
await writeFile(pending, JSON.stringify({ build, files }, null, 2));
await rename(pending, join(output, 'manifest.json'));
console.log(JSON.stringify({ build, files: files.length, bytes: files.reduce((sum, item) => sum + item.bytes, 0) }));
