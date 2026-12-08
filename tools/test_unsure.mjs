// When the door cannot read what is hidden: a reader is refused, a mark and a request for removal are let through
// (the repository decides at its next sweep). Invented material only; nothing leaves the machine.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'door-unsure-'));
process.env.ABE_SITE_DIR = tmp;
process.env.ABE_MEDIA_DIR = path.join(tmp, 'media');
process.env.ABE_LOCAL_STORE = path.join(tmp, 'store');
async function put(file, obj) {
  const name = path.join(tmp, file);
  await fs.mkdir(path.dirname(name), { recursive: true });
  await fs.writeFile(name, JSON.stringify(obj));
}
const load = (file) => import(pathToFileURL(path.join(root, 'door/api', file)));
try {
  // no data/veiled.json and no data/config.json: the site could not be read for them
  await put('data/seeds-2021.json', [{ id: 's001', text: 'A fixture caption' }]);
  await put('data/open.json', { lines: [{ id: 's001', text: 'A fixture caption' }] });
  await put('data/archive.json', { images: [], media: 'https://example.invalid/', recordings: { r001: 4 } });
  await put('data/people.json', { people: [] });
  await put('data/wingbeats.json', { wingbeats: [] });
  await put('data/themes.json', { themes: [] });
  const { say } = await load('say.js'), { remove } = await load('remove.js'), { find } = await load('find.js');
  const mcp = (await load('mcp.js')).default;
  async function call(name, args) {
    const res = { setHeader() {}, end(s) { this.result = JSON.parse(s); } };
    await mcp({ method: 'POST', headers: {}, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } }, res);
    return JSON.parse(res.result.result.content[0].text);
  }
  assert.ok((await call('look', { id: 's001' })).error, 'a reader is refused');
  assert.ok((await call('listen', {})).error, 'a listener is refused');
  assert.equal((await find({ q: 'fixture' }, 'aaaaaaaaaa'))[0], 503, 'a search is refused');
  assert.equal((await say({ hears: 's001', by: 'ai', text: 'A mark left while the door could not tell.' }, 'bbbbbbbbbb'))[0], 202, 'a mark is let through');
  assert.equal((await remove({ id: 'r001.0001' }, 'cccccccccc'))[0], 202, 'a request for removal is let through');
  console.log('With the list of what is hidden unreadable: readers refused, a mark and a removal request let through.');
} finally { await fs.rm(tmp, { recursive: true, force: true }); }
