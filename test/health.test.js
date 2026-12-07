import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';

test('health endpoint', async () => {
  const s = createApp().listen(0);
  const r = await fetch(`http://localhost:${s.address().port}/api/health`);
  assert.deepEqual(await r.json(), { ok: true });
  s.close();
});

// Hosts install the Node version from package.json "engines". If it is older than what pdfjs-dist
// needs, PDF parsing crashes in production only ("Promise.withResolvers is not a function").
test('engines.node is at least what pdfjs-dist requires', async () => {
  const { readFile } = await import('node:fs/promises');
  const min = async f => JSON.parse(await readFile(new URL(f, import.meta.url))).engines.node.match(/\d+\.\d+\.\d+|\d+/)[0].split('.').map(Number);
  const [ours, pdfjs] = [await min('../package.json'), await min('../node_modules/pdfjs-dist/package.json')];
  const cmp = (a, b) => (a[0] - b[0]) || ((a[1] || 0) - (b[1] || 0)) || ((a[2] || 0) - (b[2] || 0));
  assert.ok(cmp(ours, pdfjs) >= 0, `package.json engines.node (${ours.join('.')}) is below pdfjs-dist's (${pdfjs.join('.')})`);
});
