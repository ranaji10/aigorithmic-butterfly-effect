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
  // what the sweep refuses, the door refuses too (23 December 2026): digits and letters of any script, a person as the thing answered, a theme id that is none
  for (const [what, m] of [['a number in Devanagari digits', { hears: 's001', text: 'call \u0966\u0967\u0968\u0969\u096a\u096b\u096c\u096d\u096e\u096f', by: 'ai' }], ['a number in Bengali digits', { hears: 's001', text: '\u09e6\u09e7\u09e8 \u09e9\u09ea\u09eb \u09ec\u09ed\u09ee\u09ef', by: 'ai' }],
    ['an address in another alphabet', { hears: 's001', text: 'see \u043f\u0440\u0438\u043c\u0435\u0440.com', by: 'ai' }], ['a person as the thing answered', { hears: 'p-' + JSON.parse(fs.readFileSync(path.join(root, 'data/people.json'), 'utf8')).people[0].id.slice(2), text: 'x', by: 'ai' }],
    ['a theme id that is none', { hears: 's001', text: 'x', by: 'ai', theme: 't-no-such-theme' }]]) {
    const [sx, bx] = await j('/api/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m) });
    ok('POST /api/say refuses ' + what, sx === 422 && bx && bx.ok === false, sx + ' ' + JSON.stringify(bx).slice(0, 160));
  }
  const [sy, by] = await j('/api/say', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.8.7' }, body: JSON.stringify({ hears: 's001', text: 'In 2021 it was \u09e8\u09e6\u09e8\u09e7; \u0928\u092e\u0938\u094d\u0924\u0947, ahoj.', by: 'ai', theme: 'A new theme for the check' }) });
  ok('POST /api/say still takes words and a few digits of any script, and a new theme title', sy === 202 && by && by.ok === true, sy + ' ' + JSON.stringify(by).slice(0, 160));
  // the search: a word of the first line of 2021 must be found among the lines (the archive's text is not read in a rehearsal)
  const word = (JSON.parse(fs.readFileSync(path.join(root, 'data/seeds-2021.json'), 'utf8'))[0].text.match(/[A-Za-z]{4,}/) || ['the'])[0];
  const [s5, b5] = await j('/api/find', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q: word, kind: 'lines' }) });
  ok('POST /api/find finds a word of the first line', s5 === 200 && b5 && b5.ok === true && b5.results.some((r) => r.id === 's001'), s5 + ' ' + JSON.stringify(b5).slice(0, 200));
  const [s6] = await j('/api/find?q=' + word);
  ok('GET /api/find is refused (a question never stands in an address)', s6 === 405, String(s6));
  const [s4] = await j('/mcp/server-card');
  ok('GET /mcp/server-card answers', s4 === 200, String(s4));
  // the MCP endpoint keeps to its protocol where a client depends on it (23 December 2026): an answer with id null to what cannot be read, 405 to a client that asks for an event stream, the drawing in the tool's schema
  const rpc = (b, h) => j('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', ...(h || {}) }, body: typeof b === 'string' ? b : JSON.stringify(b) });
  const [m1, n1] = await rpc('{"jsonrpc":"2.0","id":1,"method":"ping"');
  ok('POST /mcp answers a body that is not JSON with "Parse error" and id null', m1 === 200 && n1 && n1.id === null && n1.error && n1.error.code === -32700, m1 + ' ' + JSON.stringify(n1));
  const [m2, n2] = await rpc({});
  ok('POST /mcp answers an empty request with "Invalid Request" and id null', m2 === 200 && n2 && n2.id === null && n2.error && n2.error.code === -32600, m2 + ' ' + JSON.stringify(n2));
  const [m3, n3] = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
  ok('POST /mcp still answers a notification with 202 and nothing', m3 === 202 && n3 === null, m3 + ' ' + JSON.stringify(n3));
  const [m4] = await j('/mcp', { headers: { accept: 'text/event-stream' } });
  ok('GET /mcp refuses a client that asks for an event stream (405)', m4 === 405, String(m4));
  const [m5, n5] = await j('/mcp');
  ok('GET /mcp still describes the server to anybody else', m5 === 200 && n5 && n5.mcp === true, String(m5));
  const [, n6] = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const sayTool = n6 && n6.result && n6.result.tools.find((t) => t.name === 'say');
  ok('the say tool names the drawing among what it takes', !!sayTool && !!sayTool.inputSchema.properties.mark && n6.result.tools.length === 6, JSON.stringify(sayTool && Object.keys(sayTool.inputSchema.properties)));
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
} catch (e) { ok('the rehearsal runs', false, String(e).slice(0, 300)); }
child.kill(); fs.rmSync(store, { recursive: true, force: true });
console.log(bad ? bad + ' check(s) failed.' : 'The door works with the installed storage library.');
process.exit(bad ? 1 : 0);
