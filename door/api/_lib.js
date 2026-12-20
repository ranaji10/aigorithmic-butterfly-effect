// Shared by every door endpoint. No framework. The only dependency is the blob store, and even that is optional
// (without it the door keeps things in a local folder, which is how the tests run).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BLOCK, BLOCK_WHY, FORMS, WHY } from './_rules.js';

export const SITE = process.env.ABE_SITE || 'https://ranaji10.github.io/aigorithmic-butterfly-effect/';
export const KINDS = ['human', 'ai', 'both', 'unsure'];
export { FORMS, WHY };
const LOCAL = process.env.ABE_LOCAL_STORE || '';
const HAVE_BLOB = !!process.env.BLOB_READ_WRITE_TOKEN && !LOCAL;

export function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Mcp-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id');
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return true; }
  return false;
}
// A browser attaches an Origin header to a cross-origin request (and to any write it makes); a program, an agent or an
// MCP client over HTTP attaches none. So a *writing* call that carries an Origin which is not the work's own page is a
// web page on another site, acting inside somebody's browser without them: it could quietly leave marks or ask for
// removals from the visitor's own network, past the per-visitor limits, with as many unwitting visitors as it has. The
// open invitation is for callers that act for themselves, so a write is refused in that one case only. No Origin (every
// program, agent and MCP server) is welcome, and so are the work's own page and a local rehearsal. Reads (look, listen,
// search, the inbox) stay open to every origin. The Access-Control-Allow-Origin header stays '*' for reads; this is a
// separate, server-side check, because the browser sends Origin whatever that header says.
export function fromOtherSite(req) {
  const o = (req.headers && req.headers.origin) || '';
  if (!o) return false;                         // a program, an agent, an MCP server: no Origin, always welcome
  let host, origin;
  try { const u = new URL(o); host = u.hostname.replace(/^\[|\]$/g, ''); origin = u.origin; } catch { return true; }
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return false; // dev.mjs / a rehearsal on this machine
  try { return origin !== new URL(SITE).origin; } catch { return true; } // only the work's own page may drive a browser
}
export const OTHER_SITE = 'This writes to a public artwork, so it is refused when it comes from a web page on another site in a browser, which would be acting for a person without them. Call it from a program, an agent or the MCP endpoint (which send no browser Origin), or from the work\'s own page. See ' + SITE + 'llms.txt';
export function send(res, code, obj, extra) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(extra || {})) res.setHeader(k, v);
  res.end(JSON.stringify(obj));
}
// Whatever arrives, the answer is an object: a body of `null`, a number or a bare string is an empty request, not a crash.
const obj = (x) => (x && typeof x === 'object' ? x : {});
const MAX_BODY_BYTES = 20000;
export async function body(req, res) {
  function tooLarge() {
    send(res, 413, { ok: false, problems: ['This request is too large for the door.'] });
    return null;
  }
  if (Number(req.headers?.['content-length']) > MAX_BODY_BYTES) return tooLarge();
  if (req.body != null && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return Buffer.byteLength(JSON.stringify(req.body)) > MAX_BODY_BYTES ? tooLarge() : req.body;
  }
  let raw = req.body;
  if (raw == null) {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_BODY_BYTES) return tooLarge();
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    raw = Buffer.concat(chunks).toString('utf8');
  }
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return tooLarge();
  try { return obj(JSON.parse(raw)); } catch { return {}; }
}
// Characters nobody can see (controls, bidi overrides, zero-width marks, blank fillers, the Unicode "tag" block) are dropped
// on arrival: they hide words from people while showing them to machines, or slip a link past the rules. Same list as
// INVISIBLE in tools/wingbeat.py, which has the last word.
const INVISIBLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u115f\u1160\u180e\u200b\u202a-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb]|\udb40[\udc00-\udc7f]/g;
export const clean = (s, limit) => {
  s = s == null || typeof s === 'object' ? '' : String(s);
  s = s.replace(INVISIBLE, '').replace(/[\uD800-\uDFFF]/gu, '').normalize('NFC').replace(/\s+/g, ' ').trim();
  return limit ? Array.from(s).slice(0, limit).join('') : s;
};
// What went wrong stays in the door's own log; the caller is told only that something did.
export const stuck = (e) => { console.error('door stuck:', e); return 'The door stuck. Try again in a minute, or use the GitHub way described in ' + SITE + 'llms.txt'; };
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const day = () => new Date().toISOString().slice(0, 10);

// Who is at the door: a hash of the address that changes every day and cannot be turned back into the address.
// One IPv6 customer usually holds a whole /64 (18 billion billion addresses), so the limits count the network, not the address.
export function network(ip) {
  ip = String(ip || 'unknown').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (ip.startsWith('::ffff:') && ip.includes('.')) return ip.slice(7);
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::');
  const a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  const all = ip.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
export function visitor(req) {
  const h = req.headers || {};
  const ip = network(String(h['x-real-ip'] || h['x-vercel-forwarded-for'] || h['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0]);
  const salt = sha('abe:' + (process.env.BLOB_READ_WRITE_TOKEN || process.env.ABE_SALT || 'local'));
  return sha(ip + '|' + day() + '|' + salt).slice(0, 10);
}
// Best-effort pacing in memory. The authoritative limits are applied later, in the repository, by tools/wingbeat.py.
const seen = new Map();
export function tooFast(v, perDay, gapMs = 8000) {
  const now = Date.now(), d = day();
  let e = seen.get(v);
  if (!e || e.d !== d) { e = { d, n: 0, t: 0 }; seen.set(v, e); }
  if (now - e.t < gapMs) return 'Slowly. One mark at a time; try again in a few seconds.';
  if (e.n >= perDay) return 'That is enough for one day from one place. The work is slow on purpose; it will be here tomorrow.';
  e.n++; e.t = now;
  if (seen.size > 5000) for (const [k, x] of seen) if (x.d !== d) seen.delete(k);
  if (seen.size > 20000) seen.clear(); // a flood of new places: forget them all, the repository still counts
  return '';
}

// ---- the published work, read back from the site (cached briefly) ----
const cache = new Map();
export async function site(file, ttl = 120000) {
  const hit = cache.get(file);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  let v = null;
  try {
    if (process.env.ABE_SITE_DIR) v = JSON.parse(fs.readFileSync(path.join(process.env.ABE_SITE_DIR, file), 'utf8'));
    else { const r = await fetch(SITE + file, { headers: { 'User-Agent': 'abe-door/1' } }); if (r.ok) v = await r.json(); }
  } catch { v = null; }
  if (v !== null) cache.set(file, { t: Date.now(), v }); else if (hit && !['data/veiled.json', 'data/people.json'].includes(file)) return hit.v; // what is hidden and who is here are never answered from memory
  return v;
}
// The archive repository's own files (what a machine read and heard), from wherever the work says its media are. In a
// rehearsal they come from ABE_MEDIA_DIR, and without one nothing is fetched: a rehearsal never leaves the machine.
export async function media(file, ttl = 600000) {
  const key = 'media:' + file, hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  let v = null;
  try {
    if (process.env.ABE_MEDIA_DIR) v = JSON.parse(fs.readFileSync(path.join(process.env.ABE_MEDIA_DIR, file), 'utf8'));
    else if (!process.env.ABE_SITE_DIR) { const a = await site('data/archive.json'); const r = a && a.media ? await fetch(a.media + file, { headers: { 'User-Agent': 'abe-door/1' } }) : null; if (r && r.ok) v = await r.json(); }
  } catch { v = null; }
  if (v !== null) cache.set(key, { t: Date.now(), v }); else if (hit) return hit.v;
  return v;
}
export async function siteText(file) {
  try {
    if (process.env.ABE_SITE_DIR) return fs.readFileSync(path.join(process.env.ABE_SITE_DIR, file), 'utf8');
    const r = await fetch(SITE + file); return r.ok ? await r.text() : '';
  } catch { return ''; }
}
export const visible = (id, gone) => !Object.hasOwn(gone, id) && !Object.hasOwn(gone, id.split('.')[0]);
export async function exists(id) {
  id = String(id || '');
  const [seeds, wb, arch, themes, veiled] = await Promise.all([site('data/seeds-2021.json'), site('data/wingbeats.json'), site('data/archive.json'), site('data/themes.json'), site('data/veiled.json')]);
  if (!seeds || !wb || !veiled?.ids) return null; // cannot tell right now. A reader is refused (mcp.js, find.js); a mark is let through, the repository decides
  if (!visible(id, veiled.ids)) return false;
  if (/^s\d{3}$/.test(id)) return seeds.some((s) => s.id === id);
  if (/^w\d{6}$/.test(id)) return wb.wingbeats.some((w) => w.id === id && !w.removed);
  if (/^m\d{5}$/.test(id)) return !!arch && arch.images.includes(Number(id.slice(1)));
  if (/^r\d{3}$/.test(id)) return !!arch && id in arch.recordings;
  const m = /^(r\d{3})\.(\d{4})$/.exec(id);
  if (m) return !!arch && m[1] in arch.recordings && Number(m[2]) < Number(arch.recordings[m[1]]);
  if (/^t-[a-z0-9-]{1,60}$/.test(id)) return !!themes && themes.themes.some((t) => t.id === id);
  if (/^p-[a-z0-9-]{1,40}$/.test(id)) { const p = await site('data/people.json'); return !!p && p.people.some((x) => x.id === id); }
  return false;
}

// ---- the same reading rules as tools/wingbeat.py (which has the last word) ----
const URLISH = /(:\/\/|www\.|\b[\w-]+\.(com|org|net|io|ly|me|co|app|xyz|ru|cn|info|dev|ai|gg|tv|biz|shop|top)\b)/i;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
const HANDLE = /(^|[^\p{L}\p{N}_])@[\p{L}\p{N}_]+/u;
const DIGITS = /(\d[\s().-]?){7,}/;
export function textProblems(field, v) {
  const bad = [];
  if (!v) return bad;
  v = String(v).normalize('NFKC'); // full-width and other look-alike letters are read as the letters they stand for
  if (URLISH.test(v)) bad.push(`No links in "${field}". The work carries words, not addresses.`);
  if (EMAIL.test(v) || DIGITS.test(v)) bad.push(`No email addresses or phone numbers in "${field}".`);
  if (HANDLE.test(v)) bad.push(`No @handles in "${field}". Nobody gets named here who did not come by themselves.`);
  for (let i = 0; i < BLOCK.length; i++) if (BLOCK[i].test(v)) { bad.push(`"${field}" reads as ${BLOCK_WHY[i]}, which this work does not carry.`); break; }
  return bad;
}
export function normalise(raw) {
  let by = clean(raw.by || raw.kind, 20).toLowerCase();
  by = { 'a human': 'human', 'an ai': 'ai' }[by] || by;
  const w = { hears: clean(raw.hears, 63).toLowerCase(), text: clean(raw.text, 0), by, name: clean(raw.name, 40) || 'anonymous' };
  for (const [k, lim] of [['model', 60], ['theme', 64], ['mark', 0], ['form', 20]]) { const v = clean(raw[k], lim); if (v) w[k] = v; }
  return w;
}
export async function problems(w) {
  const bad = [];
  if (!(w.text || w.mark || w.form || w.theme || w.here)) bad.push('It is empty. Leave words, a drawn mark, a way of seeing, or a theme.');
  const length = Array.from(w.text).length;
  if (length > 280) bad.push(`The line is ${length} characters; the limit is 280.`);
  if (!KINDS.includes(w.by)) bad.push('"by" must be one of: ' + KINDS.join(', ') + '. Say truthfully who is answering.');
  const ok = await exists(w.hears);
  if (ok === false) bad.push(`"hears" must be the id of something in the work (got "${w.hears}"). Ids look like s013, w000042, m00123, r026, r026.0431 or t-snow.`);
  for (const f of ['text', 'name', 'model', 'theme']) bad.push(...textProblems(f, w[f] || ''));
  if (w.mark && (w.mark.length > 3000 || !/^[0-9,; ]+$/.test(w.mark))) bad.push('"mark" must be strokes written as "x,y x,y;x,y x,y" with whole numbers from 0 to 999.');
  if (w.form && !new RegExp('^(' + FORMS.join('|') + ')(:\\d{1,9})?$').test(w.form)) bad.push('"form" must be one of: ' + FORMS.join(', ') + ', optionally followed by ":number".');
  if (w.theme && w.theme.length > 48 && !/^t-/.test(w.theme)) bad.push('A new theme title can be at most 48 characters.');
  return bad;
}
// A friend from the 2021 calls proves who they are with the private link the author sent them.
export async function claimed(person, token) {
  person = clean(person, 44); token = clean(token, 80);
  if (!person || !token) return false;
  const p = await site('data/people.json', 30000);
  const who = p && p.people.find((x) => x.id === person);
  return !!(who && who.lock && who.lock === sha(token));
}

// ---- the waiting room: small JSON files, one per mark ----
async function blob() { return await import('@vercel/blob'); }
// The waiting room is small on purpose. If it is ever full (a flood, or the sweep has not come by for days) the door says
// so instead of filling the store without end.
export const INBOX_CAP = 1000;
let counted = { t: 0, n: 0 };
async function waiting() {
  if (Date.now() - counted.t < 30000) return counted.n;
  let n = 0;
  if (HAVE_BLOB) { const { list } = await blob(); const r = await list({ prefix: 'inbox/', limit: INBOX_CAP }); n = r.blobs.length; }
  else if (LOCAL) { const d = path.join(LOCAL, 'inbox'); n = fs.existsSync(d) ? fs.readdirSync(d).length : 0; }
  counted = { t: Date.now(), n };
  return n;
}
export class DoorFull extends Error {}
export const FULL = 'The door is full right now and cannot hold another mark until the next sweep has taken some in. Come back in a few hours, or use the GitHub way described in ' + SITE + 'llms.txt';
// Put it in the waiting room, or say plainly that there is no room.
export async function shelve(item) { try { await putItem(item); return null; } catch (e) { if (e instanceof DoorFull) return [503, { ok: false, problems: [FULL] }]; throw e; } }
export async function putItem(item) {
  const id = item.door;
  const text = JSON.stringify(item);
  if (text.length > 6000) throw new DoorFull('too large');
  if ((await waiting()) >= INBOX_CAP) throw new DoorFull('full');
  counted.n++;
  if (HAVE_BLOB) {
    const { put } = await blob();
    await put(`inbox/${id}.json`, text, { access: 'public', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 });
  } else if (LOCAL) {
    fs.mkdirSync(path.join(LOCAL, 'inbox'), { recursive: true });
    fs.writeFileSync(path.join(LOCAL, 'inbox', id + '.json'), text);
  } else throw new Error('The door has no storage connected yet.');
}
export async function listItems() {
  const out = [];
  if (HAVE_BLOB) {
    const { list } = await blob();
    let cursor;
    do {
      const r = await list({ prefix: 'inbox/', limit: 1000, cursor });
      for (const b of r.blobs) out.push({ url: b.url, at: b.uploadedAt });
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor && out.length < 3000);
    const items = [];
    for (let i = 0; i < out.length; i += 12) {
      const batch = await Promise.all(out.slice(i, i + 12).map(async (b) => {
        try {
          const r = await fetch(b.url, { signal: AbortSignal.timeout(8000) });
          if (!r.ok) return null;
          const item = await r.json();
          return { ...item, _url: b.url };
        } catch { return null; }
      }));
      items.push(...batch.filter(Boolean));
    }
    if (out.length && !items.length) throw new Error('Inbox files could not be read.');
    return items;
  }
  if (LOCAL) {
    const d = path.join(LOCAL, 'inbox');
    if (!fs.existsSync(d)) return [];
    return fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => { const j = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); j._url = path.join(d, f); return j; });
  }
  return [];
}
export async function dropItems(urls) {
  if (!urls.length) return;
  if (HAVE_BLOB) { const { del } = await blob(); await del(urls); }
  else for (const u of urls) { try { fs.unlinkSync(u); } catch {} }
}
export const newId = () => Date.now().toString(36) + '-' + crypto.randomBytes(5).toString('hex');
export const storageReady = () => HAVE_BLOB || !!LOCAL;
