// Does the door still work with the storage library that is installed in door/node_modules?
//   cd door && npm ci --ignore-scripts && cd .. && node tools/door_check.mjs
// Used by .github/workflows/dependencies.yml before a dependency update is merged, and by hand before any change to door/.
// It never touches the real store and nothing leaves the machine:
//   1. the door's own storage functions (door/api/_lib.js) run against a stand-in for the blob service on this machine, and
//      every request they make is compared with what the service is known to accept;
//   2. the whole door is started as in a rehearsal (door/dev.mjs) and a mark is left and found again.
// Prints one line per check; exits 1 if anything is off.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = process.env.ABE_CHECK_ROOT || path.dirname(path.dirname(fileURLToPath(import.meta.url)));   // ABE_CHECK_ROOT: check another checkout with this script
let bad = 0;
const ok = (name, cond, detail) => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond || !detail ? '' : '  -> ' + detail)); if (!cond) bad++; };

// ---- 1. the storage functions against a stand-in ----
const seen = [], kept = {};
const srv = http.createServer((q, s) => { let b = ''; q.on('data', (c) => b += c); q.on('end', () => {
  const u = new URL(q.url, 'http://x'); seen.push({ m: q.method, p: u.pathname, q: Object.fromEntries(u.searchParams), h: q.headers, b });
  const self = 'http://127.0.0.1:' + srv.address().port;
  s.setHeader('content-type', 'application/json');
  if (q.method === 'PUT') { const pn = u.searchParams.get('pathname'); kept[pn] = b; return s.end(JSON.stringify({ url: self + '/file/' + pn, downloadUrl: self + '/file/' + pn, pathname: pn, contentType: 'application/json', contentDisposition: 'inline', etag: '"e"' })); }
  if (q.method === 'GET' && u.pathname.startsWith('/file/')) return s.end(kept[u.pathname.slice(6)] || 'null');
  if (q.method === 'GET') return s.end(JSON.stringify({ blobs: Object.keys(kept).map((pn) => ({ url: self + '/file/' + pn, downloadUrl: self + '/file/' + pn, pathname: pn, size: kept[pn].length, uploadedAt: new Date().toISOString(), etag: '"e"' })), hasMore: false, folders: [] }));
  if (q.method === 'POST' && u.pathname === '/delete') { try { for (const x of JSON.parse(b).urls) delete kept[new URL(x).pathname.slice(6)]; } catch {} return s.end('null'); }
  s.statusCode = 404; s.end('{}'); }); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
process.env.VERCEL_BLOB_API_URL = 'http://127.0.0.1:' + srv.address().port;
process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_rehearsal_notarealsecret';
delete process.env.ABE_LOCAL_STORE;
process.env.ABE_SITE_DIR = root;
try {
  const lib = await import(pathToFileURL(path.join(root, 'door/api/_lib.js')).href);
  ok('the door sees a blob store', lib.storageReady());
  await lib.putItem({ kind: 'say', door: 'check-1', t: new Date().toISOString(), hears: 's001', text: 'rehearsal', by: 'ai' });
  const put = seen.find((x) => x.m === 'PUT');
  ok('put: one PUT to /?pathname=inbox/<id>.json', !!put && put.p === '/' && put.q.pathname === 'inbox/check-1.json', JSON.stringify(put && [put.p, put.q]));
  ok('put: no random suffix, JSON, one minute of cache', !!put && put.h['x-add-random-suffix'] === '0' && put.h['x-content-type'] === 'application/json' && put.h['x-cache-control-max-age'] === '60', JSON.stringify(put && Object.fromEntries(Object.entries(put.h).filter(([k]) => k.startsWith('x-')))));
  ok('put: the mark arrives whole', !!put && JSON.parse(put.b).door === 'check-1');
  const items = await lib.listItems();
  const ls = seen.filter((x) => x.m === 'GET' && x.p === '/');
  ok('list: GET /?prefix=inbox/ with a limit', ls.length > 0 && ls.every((x) => x.q.prefix === 'inbox/' && +x.q.limit > 0), JSON.stringify(ls.map((x) => x.q)));
  ok('list: the mark is read back with its address', items.length === 1 && items[0].door === 'check-1' && /inbox\/check-1\.json$/.test(items[0]._url || ''), JSON.stringify(items).slice(0, 200));
  await lib.dropItems(items.map((x) => x._url));
  const del = seen.find((x) => x.m === 'POST' && x.p === '/delete');
  ok('delete: POST /delete with the addresses', !!del && JSON.parse(del.b).urls.length === 1 && Object.keys(kept).length === 0, del && del.b);
  ok('every request carries the store token', seen.filter((x) => !x.p.startsWith('/file/')).every((x) => x.h.authorization === 'Bearer ' + process.env.BLOB_READ_WRITE_TOKEN));
} catch (e) { ok('the storage functions run', false, String(e && e.stack || e).slice(0, 400)); }
srv.close();

// ---- 2. the whole door, as in a rehearsal ----
const store = fs.mkdtempSync(path.join(os.tmpdir(), 'abe-door-')), port = 18000 + Math.floor(Math.random() * 2000), base = 'http://localhost:' + port;
const env = { ...process.env, ABE_LOCAL_STORE: store }; delete env.BLOB_READ_WRITE_TOKEN; delete env.VERCEL_BLOB_API_URL;
const child = spawn(process.execPath, [path.join(root, 'door/dev.mjs'), String(port)], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; child.stdout.on('data', (d) => out += d); child.stderr.on('data', (d) => out += d);
try {
  for (let i = 0; i < 50 && !/rehearsal at/.test(out); i++) await new Promise((r) => setTimeout(r, 200));
  ok('the door starts', /rehearsal at/.test(out), out.slice(-300));
  const j = async (p, o) => { const r = await fetch(base + p, o); let body = null; try { body = await r.json(); } catch {} return [r.status, body]; };
  const [s0, b0] = await j('/api');
  ok('GET /api describes the door', s0 === 200 && !!b0, String(s0));
  const [s1, b1] = await j('/api/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hears: 's001', text: 'A rehearsal mark; it never leaves this machine.', by: 'ai', name: 'door check' }) });
  ok('POST /api/say takes a mark', s1 === 202 && b1 && b1.ok === true, s1 + ' ' + JSON.stringify(b1).slice(0, 200));
  const [s2, b2] = await j('/api/inbox');
  ok('GET /api/inbox shows it waiting', s2 === 200 && JSON.stringify(b2).includes('A rehearsal mark'), s2 + ' ' + JSON.stringify(b2).slice(0, 200));
  const [s3, b3] = await j('/api/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hears: 's001', text: 'see https://example.com', by: 'ai' }) });
  ok('POST /api/say still refuses a link', s3 === 422 && b3 && b3.ok === false, s3 + ' ' + JSON.stringify(b3).slice(0, 200));
  // the search: a word of the first line of 2021 must be found among the lines (the archive's text is not read in a rehearsal)
  const word = (JSON.parse(fs.readFileSync(path.join(root, 'data/seeds-2021.json'), 'utf8'))[0].text.match(/[A-Za-z]{4,}/) || ['the'])[0];
  const [s5, b5] = await j('/api/find', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q: word, kind: 'lines' }) });
  ok('POST /api/find finds a word of the first line', s5 === 200 && b5 && b5.ok === true && b5.results.some((r) => r.id === 's001'), s5 + ' ' + JSON.stringify(b5).slice(0, 200));
  const [s6] = await j('/api/find?q=' + word);
  ok('GET /api/find is refused (a question never stands in an address)', s6 === 405, String(s6));
  const [s4] = await j('/mcp/server-card');
  ok('GET /mcp/server-card answers', s4 === 200, String(s4));
  // removal (charter, section 6 and Amendment 13): a minute with the minutes seen beside it; a whole recording waits for a steward
  const rid = Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'data/archive.json'), 'utf8')).recordings).find((k) => !JSON.parse(fs.readFileSync(path.join(root, 'data/veiled.json'), 'utf8')).ids[k]);
  const post = (b) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const [s7, r7] = await j('/api/remove', post({ id: rid + '.0000', why: 'other', seen: [0, 0, -1, 'x', 99999] }));
  ok('POST /api/remove takes a minute and drops what is not a minute of it', s7 === 202 && r7.ok && r7.hidden === true && r7.minutes === 1, JSON.stringify(r7).slice(0, 200));
  await new Promise((r) => setTimeout(r, 3100)); // the door asks for three seconds between two requests from one place
  const [s8, r8] = await j('/api/remove', post({ id: rid, why: 'other' }));
  ok('POST /api/remove says that a whole recording waits for a steward', s8 === 202 && r8.ok && r8.hidden === false, JSON.stringify(r8).slice(0, 200));
  const [s9] = await j('/api/remove', post({ id: rid + '.0000', why: 'other', seen: 'all of it' }));
  ok('POST /api/remove refuses a "seen" that is not a list', s9 === 422, String(s9));
  // the door's list of what waits is kept for a minute, so the two requests are read where the rehearsal door put them
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const waiting = files(store).filter((f) => f.endsWith('.json')).map((f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }).filter((x) => x && x.kind === 'remove');
  ok('the two requests wait at the door, and a list that named nothing was not kept', waiting.length === 2 && waiting.every((x) => !('seen' in x)), JSON.stringify(waiting).slice(0, 300));
  // a write that carries the Origin of another site is a web page acting in somebody's browser without them: refused.
  // A caller without an Origin (every program and agent) and the work's own page are not; reads stay open to all.
  const elsewhere = { 'content-type': 'application/json', origin: 'https://not-the-work.example' };
  const [so1] = await j('/api/say', { method: 'POST', headers: elsewhere, body: JSON.stringify({ hears: 's001', text: 'from another site', by: 'ai' }) });
  ok('POST /api/say is refused from a web page on another site', so1 === 403, String(so1));
  const [so2] = await j('/api/remove', { method: 'POST', headers: elsewhere, body: JSON.stringify({ id: rid + '.0001', why: 'other' }) });
  ok('POST /api/remove is refused from a web page on another site', so2 === 403, String(so2));
  const [so3] = await j('/api/claim', { method: 'POST', headers: elsewhere, body: JSON.stringify({ person: 'p-nobody', token: 'x' }) });
  ok('POST /api/claim is refused from a web page on another site', so3 === 403, String(so3));
  const [, mo1] = await j('/mcp', { method: 'POST', headers: elsewhere, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'say', arguments: { hears: 's001', text: 'x', by: 'ai' } } }) });
  ok('the MCP say tool is refused from a web page on another site', !!(mo1 && mo1.error && mo1.error.code === -32600), JSON.stringify(mo1).slice(0, 160));
  const [, mo2] = await j('/mcp', { method: 'POST', headers: elsewhere, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_invitation', arguments: {} } }) });
  ok('an MCP read tool stays open to every origin', !!(mo2 && mo2.result && !mo2.error), JSON.stringify(mo2).slice(0, 120));
  const [so4] = await j('/api/inbox', { headers: { origin: 'https://not-the-work.example' } });
  ok('GET /api/inbox stays open to every origin', so4 === 200, String(so4));
  const [so5] = await j('/api/say', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://ranaji10.github.io' }, body: JSON.stringify({ hears: 's001', text: "the work's own page", by: 'ai' }) });
  ok("POST /api/say is not blocked from the work's own page", so5 !== 403, String(so5));
} catch (e) { ok('the rehearsal runs', false, String(e).slice(0, 300)); }
child.kill(); fs.rmSync(store, { recursive: true, force: true });
console.log(bad ? bad + ' check(s) failed.' : 'The door works with the installed storage library.');
process.exit(bad ? 1 : 0);
