// A sentence that is being said is heard to its end (Amendment 16; made to hold on 11 December 2026): the rule, and the page keeping it.
//   node tools/dark/sentence.mjs <archiveDir> [part of a name]     (the server of this folder must be running: see server.mjs)
// What was heard of a recording comes in pieces of a few seconds; a sentence ends where a piece ends in . ? or !, or where nothing
// is said for 0.8 s after it. This file states that rule a second time, in its own words (refEnd, refStart), finds stretches of the
// real recordings that are each kind of case, and plays them on the page: the page must stop where this file says.
// Every piece of sound is a tone here, so what is checked is the second a stretch begins and ends at, never what is heard.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open, done, sleep, BASE } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), site = path.resolve(here, '../..');
const arch = process.argv[2], FILTER = process.argv[3] || '', CONC = Number(process.env.CONC || 2);
if (!arch) { console.error('usage: node tools/dark/sentence.mjs <archiveDir> [filter]'); process.exit(2) }
const J = f => JSON.parse(fs.readFileSync(f, 'utf8')), pad = (n, w) => String(n).padStart(w, '0');
const recs = J(path.join(arch, 'r/index.json')).recordings, R = Object.fromEntries(recs.map(r => [r.id, r]));
const snd = J(path.join(arch, 'i/sound.json')), veiled = J(path.join(site, 'data/veiled.json')).ids || {};
const rawC = {}, raw = id => rawC[id] || (rawC[id] = J(path.join(arch, 'r', id, 'voice.json')).segs || []);
/* what the page holds of a recording: without the minutes that are not shown (`more`: minutes a scenario hides besides) */
const segs = (id, more = {}) => raw(id).filter(g => { const k = id + '.' + pad(Math.floor(g[0] / 60), 4); return !veiled[id] && !veiled[k] && !more[k] });
const hasAud = (r, sec) => (r.aud || []).includes(Math.floor(sec / 3600));
const clean = id => !Object.keys(veiled).some(k => k.slice(0, 4) == id); /* a recording with nothing hidden: the simple cases are taken from these */

/* the rule, said again */
const STOP = /[.?!…।]["'”’)\]]*\s*$/, PAUSE = 0.8, CAP_REC = 20, CAP_SHOT = 12, LEAD = 6;
function refEnd(S, t, cap) { /* [the second at which what is being said at t is over, or 0; which case it is] */
  const at = S.findIndex(g => g[1] > t);
  if (at < 0) return [0, 'quiet'];
  if (S[at][0] > t) { /* between two pieces */
    const before = at ? S[at - 1] : null;
    if (S[at][0] - t >= PAUSE || !before || STOP.test(before[2] || '') || S[at][0] - before[1] >= PAUSE) return [0, 'quiet'];
  }
  let lastEnd = null;
  for (let i = at; i < S.length; i++) {
    const g = S[i], next = S[i + 1];
    if (g[1] > t + cap) break;
    lastEnd = g[1];
    if (STOP.test(g[2] || '') || !next || next[0] - g[1] >= PAUSE) return [g[1] + .3, 'sentence'];
  }
  return lastEnd != null ? [lastEnd + .3, 'boundary'] : [t + cap, 'cap'];
}
function refStart(S, i, floor) { /* where the sentence of piece i began, looking back no further than `floor` */
  let s = S[i][0];
  while (i > 0) { const p = S[i - 1]; if (p[0] < floor || STOP.test(p[2] || '') || S[i][0] - p[1] >= PAUSE) break; i--; s = S[i][0] }
  return s;
}
/* where the sound of a picture or a line must begin and end: e = [recording, first word, last word] as the page has it */
function shotWant(e, { lead = true, tail = true, more = {} } = {}) {
  const [rid, t0, t1] = e, r = R[rid], S = segs(rid, more); let from = Math.max(0, t0 - .6), until = t1 + .6;
  if (lead) { const i = S.findIndex(g => g[0] <= t0 && g[1] > t0); if (i >= 0 && t0 - S[i][0] <= LEAD) { const a = Math.max(0, refStart(S, i, t0 - LEAD) - .3); if (a < from && hasAud(r, a)) from = a } }
  let how = 'off';
  if (tail) { let z; [z, how] = refEnd(S, t1 + .3, CAP_SHOT); if (z) { const mb = (Math.floor(t1 / 60) + 1) * 60; if (z > mb && (veiled[rid + '.' + pad(mb / 60, 4)] || more[rid + '.' + pad(mb / 60, 4)])) { z = mb; how = 'hidden' } until = Math.max(until, Math.min(z, r.sec)) } }
  return { from, until, how };
}

/* a number generator that gives the same cases every run */
let seed = 20261211; const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 };
const calls = recs.filter(r => r.kind == 'call' && r.lines && (r.aud || []).length);
const oneChunk = (a, b) => Math.floor(a / 600) == Math.floor(b / 600);

/* a stretch of a call for the wander: it begins at a piece, is D seconds long, and what follows its end is the case wanted */
function recCase(D, want, { cross = null, maxSec = 1e9, video = false } = {}) {
  for (let n = 0; n < 60000; n++) {
    const r = calls[Math.floor(rnd() * calls.length)]; if (!clean(r.id) || (video && !(r.video && r.ia && /\.mp4$/.test(r.file || '')))) continue;
    const S = segs(r.id), g = S[Math.floor(rnd() * S.length)]; if (!g || (g[2] || '').trim().length < 12) continue;
    const s = g[0], b = s + D, m = Math.floor(s / 60); if (b > r.sec - 60 || b > maxSec || !hasAud(r, s) || Math.floor(b / 60) != m) continue;
    const [z, how] = refEnd(S, b, CAP_REC); if (how != want) continue;
    const end = z || b; if (!oneChunk(s, end + 1) || !hasAud(r, end)) continue;
    if (how == 'sentence' && (z - b < 3 || z - b > 12)) continue;
    if (how == 'boundary' && z - b < 5) continue;
    if (cross === true && !(Math.floor(z / 60) > m && z - (m + 1) * 60 > 2)) continue;
    if (cross === false && Math.floor(end / 60) != m) continue;
    return { rid: r.id, id: r.id + '.' + pad(m, 4), m, s, b, z, how };
  }
  return null;
}
/* a minute of a call as a theme or a list gives it: it ends on the minute, in the middle of something said */
function listCase(minTail, maxTail = 14) {
  for (let n = 0; n < 60000; n++) {
    const r = calls[Math.floor(rnd() * calls.length)]; if (!clean(r.id)) continue;
    const m = Math.floor(rnd() * (r.min - 3)), b = (m + 1) * 60, S = segs(r.id); if (!hasAud(r, b - 5) || !hasAud(r, b + 25) || !oneChunk(b - 5, b + 25)) continue;
    const [z, how] = refEnd(S, b, CAP_REC); if (how != 'sentence' || z - b < minTail || z - b > maxTail) continue;
    return { rid: r.id, id: r.id + '.' + pad(m, 4), next: r.id + '.' + pad(m + 1, 4), m, b, z };
  }
  return null;
}
/* a sentence that runs over the end of a minute inside one piece, so that hiding the minute after it must cut the stretch there */
function hiddenCase(D) {
  for (let n = 0; n < 200000; n++) {
    const r = calls[Math.floor(rnd() * calls.length)]; if (!clean(r.id)) continue;
    const S = segs(r.id), g = S[Math.floor(rnd() * S.length)]; if (!g) continue;
    const mb = (Math.floor(g[0] / 60) + 1) * 60; if (!(g[1] - mb > 2.5 && mb - g[0] > 1.5 && mb - g[0] < 8)) continue;
    const b = g[0] + 1, s = b - D, m = mb / 60 - 1; if (Math.floor(s / 60) != m || !hasAud(r, s) || !oneChunk(s, mb + 1)) continue;
    const j = S.findIndex(x => x[0] >= s); if (j < 0 || S[j][0] >= b) continue; /* somebody speaks in it */
    return { rid: r.id, id: r.id + '.' + pad(m, 4), m, s, b, mb, hide: r.id + '.' + pad(m + 1, 4) };
  }
  return null;
}

/* the state of the page twenty times a second, and once more (z) at every moment the page itself stops the sound: the second a
   stretch ends at is the second its sound was stopped at, and a sample taken every 50 ms can miss it when the next thing is quick */
const SAMPLE = () => {
  window.__sm = []; const take = z => { const s = window.__t.s; window.__sm.push({ t: Date.now(), z, cur: s.cur, p: s.playing, m: s.playMode, pos: s.playPos, sl: s.shotLive, al: s.audioLive, vl: s.vidLive, k: s.audKey, aT: s.aT, aP: s.aPaused, lit: window.__t.lit, w: window.__t.words }) };
  setInterval(() => take(0), 50);
  const a = window.__t.audio, pause = a.pause.bind(a); a.pause = () => { if (!a.paused) take(1); return pause() } };
const NOVIDEO = 'ia=' + encodeURIComponent(BASE + 'ia-none/'); /* no full-length video comes: the call is heard from its pieces of sound, at any second of it */
const jobs = [], results = [];
const wants = (name, fn) => { if (!FILTER || name.includes(FILTER)) jobs.push([name, fn]) };
const on = async (opts, fn) => { const T = await open('desktop', opts); try { await T.page.evaluate(SAMPLE); return await fn(T) } finally { await T.close() } };
/* put a thing on the stage: left to itself or chosen, in a list or not, a recording at a second of it */
const stage = (T, id, { drift = false, sec = null, list = null } = {}) => T.page.evaluate(async ([id, drift, sec, list]) => { await window.__t.go(id, drift ? { drift: 1 } : {}); if (list) window.__t.ctx = { kind: 'list', list }; if (sec != null) window.__t.seekAt = { id, sec } }, [id, drift, sec, list]);
const sm = T => T.page.evaluate(() => window.__sm);
const near = (x, a, b) => x >= a && x <= b, f1 = x => x == null ? 'none' : (+x).toFixed(1);
/* of a recording on the stage: the first and the last second it was at while this thing stood there */
const recSpan = (L, id) => {
  const A = L.filter(x => !x.z && x.cur == id && x.p && x.m == 'rec'); if (!A.length) return { A };
  let last = Math.max(...A.map(x => x.pos));
  /* the step at which the stretch ends also sends the work on, and the next thing can be on the stage before the next sample is
     taken: the second it ended at is then still standing in the first samples after it */
  const i = L.lastIndexOf(A[A.length - 1]); for (const x of L.slice(i + 1, i + 4)) if (x.pos > last && x.pos <= last + .6) last = x.pos;
  for (const x of L) if (x.z && x.cur == id && x.k && x.k.split('/')[0] == id.slice(0, 4)) { const at = +x.k.split('/')[1] * 600 + x.aT; if (at > last && at <= last + .6) last = at }
  return { first: A[0].pos, last, A } };
/* of a picture's sound: the first and the last second of the recording that sounded */
const shotSpan = (L, id) => { const A = L.filter(x => !x.z && x.cur == id && x.sl && !x.aP && x.k).map(x => ({ ...x, at: +x.k.split('/')[1] * 600 + x.aT })); return A.length ? { first: A[0].at, last: Math.max(...A.map(x => x.at)), A } : { A } };

/* ---- 1. the rule itself: the page's sentEnd and sentStart against this file's, on every picture and line and on the calls ---- */
wants('the rule: the page and this file agree on every picture, every line and 300 seconds of every call', async ck => on({ hash: 's002' }, async T => {
  const ask = {}; const put = (rid, q) => (ask[rid] || (ask[rid] = [])).push(q);
  for (const e of Object.values(snd.at)) put(e[0], [e[2] + .3, CAP_SHOT, e[1]]);
  for (const e of Object.values(snd.lines || {})) put(e[0], [e[2] + .3, CAP_SHOT, e[1]]);
  for (const r of calls) { const S = raw(r.id); for (let k = 0; k < 300 && S.length; k++) put(r.id, [S[Math.floor(rnd() * S.length)][0] + 60, CAP_REC, -1]) }
  let n = 0, bad = 0, first = ''; const kinds = {};
  for (const [rid, qs] of Object.entries(ask)) {
    const got = await T.page.evaluate(async ([rid, qs, lead]) => { const S = (await (await fetch('/media/r/' + rid + '/voice.json')).json()).segs || []; return qs.map(([t, cap, t0]) => { const i = t0 < 0 ? -1 : S.findIndex(g => g[0] <= t0 && g[1] > t0); return [window.__t.sentEnd(S, t, cap), i < 0 ? -1 : window.__t.sentStart(S, i, t0 - lead)] }) }, [rid, qs, LEAD]);
    const S = raw(rid);
    qs.forEach(([t, cap, t0], k) => {
      const [z, how] = refEnd(S, t, cap), i = t0 < 0 ? -1 : S.findIndex(g => g[0] <= t0 && g[1] > t0), a = i < 0 ? -1 : refStart(S, i, t0 - LEAD);
      n++; kinds[how] = (kinds[how] || 0) + 1;
      if (Math.abs(got[k][0] - z) > 1e-6 || Math.abs(got[k][1] - a) > 1e-6) { bad++; if (!first) first = `${rid} at ${t}: page ${got[k]} file ${[z, a]}` }
    });
  }
  ck(`the same second in all ${n} cases`, bad == 0, bad ? `${bad} differ; first: ${first}` : JSON.stringify(kinds));
  const k = await T.page.evaluate(() => window.__t.K);
  ck('the page has the numbers this file has', k.HUSH == PAUSE && k.SENT_REC == CAP_REC && k.SENT_SHOT == CAP_SHOT && k.SENT_LEAD == LEAD, JSON.stringify(k));
}));

/* ---- 2. left to itself: a stretch of a call ---- */
const D = 4;
const wander = (name, c, { query = 't_drift=' + D + '&' + NOVIDEO, raw = true, check }) => wants(name, async ck => {
  if (!c) return ck('a case of this kind is in the recordings', false, 'none found');
  await on({ hash: 's002', query, raw }, async T => {
    await stage(T, c.id, { drift: true, sec: c.s }); await T.play();
    const left = await T.until(s => s.cur != c.id, (c.b - c.s + CAP_REC + 12) * 1000), L = await sm(T), sp = recSpan(L, c.id);
    ck('it played, and the work went somewhere else by itself', left && sp.A.length > 4, `${c.id} from ${f1(c.s)}: ${sp.A.length} samples, left ${left}`);
    if (raw) ck('it began at the second asked for', near(sp.first, c.s - .2, c.s + 1.6), `${f1(sp.first)} for ${f1(c.s)}`);
    check(ck, sp, L);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  });
});
{ const c = recCase(D, 'sentence', { cross: false });
  wander('left to itself, a sentence is being said when the time is up: heard to its end', c, { check: (ck, sp) => {
    ck('it went on past the time', sp.last > c.b + 1.5, `${f1(sp.last)} past ${f1(c.b)}`);
    ck('it stopped where the sentence ends', near(sp.last, c.z - .1, c.z + .8), `${f1(sp.last)} for ${f1(c.z)} (${f1(c.z - c.b)} s more)`) } }) }
{ const c = recCase(D, 'quiet', { cross: false });
  wander('left to itself, nobody is speaking when the time is up: it moves on at once', c, { check: (ck, sp) => ck('it stopped when the time was up', near(sp.last, c.b - .05, c.b + .8), `${f1(sp.last)} for ${f1(c.b)}`) }) }
{ const c = recCase(D, 'boundary');
  wander('left to itself, somebody speaks on and on: it stops between two pieces, within twenty seconds', c, { check: (ck, sp) => ck('it stopped at the last gap before the limit', near(sp.last, c.z - .1, c.z + .8) && c.z <= c.b + CAP_REC + .31, `${f1(sp.last)} for ${f1(c.z)} (${f1(c.z - c.b)} s more)`) }) }
{ const c = recCase(D, 'cap');
  wander('left to itself, one piece longer than the limit: it stops at twenty seconds', c, { check: (ck, sp) => ck('it stopped at the limit', near(sp.last, c.b + CAP_REC - .1, c.b + CAP_REC + .8), `${f1(sp.last)} for ${f1(c.b + CAP_REC)}`) }) }
{ const c = recCase(D, 'sentence', { cross: true });
  wander('left to itself, the sentence runs into the next minute: the stage stays where it is', c, { check: (ck, sp) => {
    ck('it stopped where the sentence ends', near(sp.last, c.z - .1, c.z + .8), `${f1(sp.last)} for ${f1(c.z)}`);
    ck('the minute on the stage did not change meanwhile', sp.A.some(x => Math.floor(x.pos / 60) > c.m), `samples past the minute: ${sp.A.filter(x => Math.floor(x.pos / 60) > c.m).length}`) } }) }
{ const c = recCase(8, 'sentence', { cross: false, maxSec: 1300, video: true });
  wander('left to itself, the call plays as its video: the same end', c && { ...c }, { query: 't_drift=8', check: (ck, sp) => {
    ck('the video had taken the call over', sp.A.slice(-8).some(x => x.vl === true), `vidLive at the end: ${sp.A.slice(-3).map(x => x.vl)}`);
    ck('it stopped where the sentence ends', near(sp.last, c.z - .4, c.z + 1.2), `${f1(sp.last)} for ${f1(c.z)}`) } }) }
{ const c = recCase(D, 'sentence', { cross: false });
  wander('censored, the recording runs without its sound: nothing is waited for', c && { ...c }, { raw: false, check: (ck, sp) => ck('it left when the time was up', sp.last < c.b + 3.6, `${f1(sp.last)} for ${f1(c.b)} (a silent recording moves three seconds at a step)`) }) }
{ const c = hiddenCase(D);
  wants('left to itself, the sentence runs into a minute that is not shown: it stops at the minute', async ck => {
    if (!c) return ck('a case of this kind is in the recordings', false, 'none found');
    const routes = ctx => ctx.route(u => u.pathname == '/data/veiled.json', async rt => { const j = J(path.join(site, 'data/veiled.json')); j.ids[c.hide] = 'removed'; await rt.fulfill({ contentType: 'application/json', body: JSON.stringify(j) }) });
    await on({ hash: 's002', query: 't_drift=' + D + '&' + NOVIDEO, routes }, async T => {
      ck('the minute after it is hidden on this page', await T.page.evaluate(k => !!window.__t.gone[k], c.hide), c.hide);
      await stage(T, c.id, { drift: true, sec: c.s }); await T.play();
      const left = await T.until(s => s.cur != c.id, 40000), L = await sm(T), sp = recSpan(L, c.id);
      ck('it played and went on', left && sp.A.length > 4, `${c.id} from ${f1(c.s)}`);
      ck('it went on past the time, and not into the hidden minute', sp.last > c.b + .3 && near(sp.last, c.mb - .1, c.mb + .8), `${f1(sp.last)}: time up at ${f1(c.b)}, minute at ${c.mb}`);
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    });
  }) }

/* ---- 3. a list somebody chose (a theme is the same code): the minute ends on the minute ---- */
{ const c = listCase(4);
  wants('in a list, a minute ends inside a sentence: heard to its end, then the next of the list', async ck => {
    if (!c) return ck('a case of this kind is in the recordings', false, 'none found');
    await on({ hash: 's002', query: NOVIDEO }, async T => {
      const list = ['s001', c.id, 's003'];
      await stage(T, c.id, { sec: c.b - 4, list }); await T.play();
      const left = await T.until(s => s.cur != c.id, 45000), s = await T.s(), L = await sm(T), sp = recSpan(L, c.id);
      ck('it stopped where the sentence ends', left && near(sp.last, c.z - .1, c.z + .8), `${f1(sp.last)} for ${f1(c.z)} (the minute ends at ${c.b})`);
      ck('the stage stayed on the minute of the list while its last sentence was heard', sp.A.filter(x => x.pos > c.b + .5).length > 3, `${sp.A.filter(x => x.pos > c.b + .5).length} samples past the minute`);
      ck('then came the next of the list, not its first', s.cur == 's003', s.cur);
      const seen = JSON.parse(await T.page.evaluate(() => sessionStorage.getItem('abe-seen') || '{}'))[c.rid] || [];
      ck('the minute the sentence ended in counts as one the visitor had before them (for a request for removal)', seen.includes(c.m) && seen.includes(c.m + 1), JSON.stringify(seen));
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    });
  }) }
{ const c = listCase(7);
  wants('in a list, a pause inside the last sentence and play again: the list goes on, it does not begin again', async ck => {
    if (!c) return ck('a case of this kind is in the recordings', false, 'none found');
    await on({ hash: 's002', query: NOVIDEO }, async T => {
      await stage(T, c.id, { sec: c.b - 3, list: ['s001', c.id, 's003'] }); await T.play();
      const inTail = await T.until(s => s.cur == c.id && s.playing && s.playPos > c.b + 1.5, 20000);
      await T.page.evaluate(() => window.__t.stopPlay()); const p = await T.s(); await sleep(700);
      ck('paused inside the last sentence, the minute of the list still on the stage', inTail && p.cur == c.id && !p.playing, `${p.cur} at ${f1(p.playPos)}`);
      await T.play();
      const left = await T.until(s => s.cur != c.id, 30000), s = await T.s(), L = await sm(T), sp = recSpan(L, c.id);
      ck('the sentence was heard to its end from where it stood', left && near(sp.last, c.z - .1, c.z + .8), `${f1(sp.last)} for ${f1(c.z)}`);
      ck('then came the next of the list, not its first', s.cur == 's003', s.cur);
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    });
  }) }
{ const c = listCase(4);
  wants('in a list that holds the next minute too: play runs straight on into it, as before', async ck => {
    if (!c) return ck('a case of this kind is in the recordings', false, 'none found');
    await on({ hash: 's002', query: NOVIDEO }, async T => {
      await stage(T, c.id, { sec: c.b - 3, list: [c.id, c.next, 's003'] }); await T.play();
      const on2 = await T.until(s => s.cur == c.next && s.playing && s.playPos > c.b + 3, 20000), L = await sm(T);
      ck('the next minute came onto the stage and play went on', on2, JSON.stringify((await T.s()).cur));
      ck('without a break', !L.some(x => !x.z && x.t > L.find(y => y.p).t && !x.p), '');
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    });
  }) }

/* ---- 4. a picture or a line of 2021 with its moment of sound ---- */
const shotJobs = async () => {
  /* which stretch the page plays for a picture is the page's to say (a picture that carries a line of 2021 takes the line's) */
  const pics = Object.keys(snd.at).map(n => 'm' + pad(+n, 5)), lines = Object.keys(snd.lines || {});
  const E = await on({ hash: 's002' }, async T => T.page.evaluate(async ids => { await window.__t.needSound(); const o = {}; for (const id of ids) { const e = window.__t.shotSound(id); if (e) o[id] = [e[0], e[1], e[2], !!e[3]] } return o }, pics.concat(lines)));
  const ok = id => { const e = E[id], r = e && R[e[0]]; return r && clean(e[0]) && hasAud(r, e[1] - 8) && hasAud(r, e[2] + 14) && oneChunk(e[1] - 8, e[2] + 14) && e[2] - e[1] < 16 };
  const find = (ids, fn) => { const L = ids.filter(ok); for (let n = 0; n < 4000 && L.length; n++) { const id = L[Math.floor(rnd() * L.length)], w = shotWant(E[id]); if (fn(E[id], w, id)) return { id, e: E[id], w } } return null };
  const run = (name, c, { want = null, opts = {}, extra = null } = {}) => wants(name, async ck => {
    if (!c) return ck('a case of this kind is in the recordings', false, 'none found');
    const w = want || c.w;
    await on({ hash: c.id, query: NOVIDEO, ...opts }, async T => {
      await T.play();
      const left = await T.until(s => s.cur != c.id, (w.until - w.from + 20) * 1000), L = await sm(T), sp = shotSpan(L, c.id);
      ck('its sound played, and the work went on by itself', left && sp.A.length > 4, `${c.id}: ${sp.A.length} samples, left ${left}`);
      ck('the sound began where it should', near(sp.first, w.from - .2, w.from + .9), `${f1(sp.first)} for ${f1(w.from)} (the first word of the caption is at ${f1(c.e[1])})`);
      ck('the sound ended where it should', near(sp.last, w.until - .35, w.until + .35), `${f1(sp.last)} for ${f1(w.until)} (the last word of the caption is at ${f1(c.e[2])})`);
      const last = sp.A[sp.A.length - 1]; if (last && last.w) ck('every word of the caption was lit by then', last.lit == last.w, `${last.lit} of ${last.w}`);
      if (extra) extra(ck, sp, L);
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    });
  });
  { const c = find(pics, (e, w) => w.how == 'sentence' && w.until - e[2] > 3 && e[1] - w.from > 2.5 && e[3]);
    run('a picture whose caption begins and ends inside a sentence: the sound begins where the sentence began and goes on to its end', c, { extra: (ck, sp) => ck('no word was lit before the caption began', sp.A.filter(x => x.at < c.e[1] - .4).every(x => x.lit == 0), `${sp.A.filter(x => x.at < c.e[1] - .4 && x.lit > 0).length} early`) }) }
  { const c = find(pics, (e, w) => w.how == 'quiet' && Math.abs(w.from - (e[1] - .6)) < 1e-6);
    run('a picture whose caption is a whole sentence: as before', c) }
  { const c = find(lines, (e, w) => w.how == 'sentence' && w.until - e[2] > 2);
    run('a line of 2021 that ends inside a sentence: heard to its end', c) }
  { const c = find(pics, (e, w) => (w.how == 'boundary' || w.how == 'cap') && w.until - e[2] > 5);
    run('a picture after which somebody speaks on and on: it stops within twelve seconds', c, { extra: ck => ck('no more than twelve seconds were added', c.w.until <= c.e[2] + .3 + CAP_SHOT + .31, f1(c.w.until - c.e[2])) }) }
  { const c = find(pics, (e, w) => w.how == 'sentence' && w.until - e[2] > 3 && e[1] - w.from > 2.5 && e[2] - e[1] > 8);
    run('what was heard of the recording comes four seconds late: the old beginning, and still the sentence\'s end', c, { want: c && shotWant(c.e, { lead: false }),
      opts: { routes: ctx => ctx.route(u => c && u.pathname == '/media/r/' + c.e[0] + '/voice.json', async rt => { await sleep(4000); await rt.continue() }) } }) }
  { const c = find(pics, (e, w) => w.how == 'sentence' && w.until - e[2] > 3 && e[1] - w.from > 2.5);
    run('what was heard of the recording cannot be fetched: the picture\'s own stretch, as before', c, { want: c && shotWant(c.e, { lead: false, tail: false }),
      opts: { routes: ctx => ctx.route(u => c && u.pathname == '/media/r/' + c.e[0] + '/voice.json', rt => rt.abort()) } }) }
  { /* the piece that is being said at the caption's last word runs over the end of the minute, and that minute is hidden */
    let c = null, more = null;
    for (const id of pics.filter(ok)) { const e = E[id], S = segs(e[0]), t = e[2] + .3, g = S.find(g => g[0] <= t && g[1] > t), mb = (Math.floor(e[2] / 60) + 1) * 60; if (g && g[1] - mb > 2 && mb - t > .5 && mb - t < CAP_SHOT - 1) { more = { [e[0] + '.' + pad(mb / 60, 4)]: 1 }; c = { id, e, w: shotWant(e, { more }), mb }; if (c.w.how == 'hidden') break; c = null } }
    run('a picture whose last sentence runs into a minute that is not shown: the sound stops at the minute', c, {
      opts: { routes: ctx => ctx.route(u => u.pathname == '/data/veiled.json', async rt => { const j = J(path.join(site, 'data/veiled.json')); for (const k in more) j.ids[k] = 'removed'; await rt.fulfill({ contentType: 'application/json', body: JSON.stringify(j) }) }) },
      extra: ck => ck('the end is the minute', Math.abs(c.w.until - Math.max(c.e[2] + .6, c.mb)) < 1e-6, `${f1(c.w.until)} for ${c.mb}`) }) }
  { const c = find(pics, (e, w) => w.how == 'sentence' && w.until - e[2] > 3);
    wants('the sound switched off: a picture stands by the clock, as before', async ck => {
      if (!c) return ck('a case of this kind is in the recordings', false, 'none found');
      await on({ hash: c.id, query: NOVIDEO, sound: false }, async T => { await T.play(); const left = await T.until(s => s.cur != c.id, 30000), L = await sm(T);
        ck('it went on by itself', left, ''); ck('nothing sounded', !L.some(x => x.sl), ''); ck('no error on the page', T.errors.length == 0, T.errors.join(' | ')) });
    }) }
};

/* ---- 5. where play begins: the landing, and a call the wander goes to ---- */
const begins = (S, i) => i == 0 || STOP.test(S[i - 1][2] || '') || S[i][0] - S[i - 1][1] >= PAUSE;
wants('a visit that opens on a minute of a call: play begins at the first sentence that begins in that minute', async ck => on({ hash: 's002' }, async T => {
  const got = await T.page.evaluate(async () => { const o = []; for (let k = 0; k < 150; k++) { window.__t.seekAt = null; const id = await window.__t.pickLanding(); o.push([id, window.__t.seekAt]) } return o });
  const mins = got.filter(([id]) => /^r\d{3}\.\d{4}$/.test(id)); let bad = 0, first = '', sent = 0;
  for (const [id, at] of mins) { const rid = id.slice(0, 4), m = +id.slice(5), S = segs(rid), In = S.map((g, i) => i).filter(i => Math.floor(S[i][0] / 60) == m), fs_ = In.find(i => begins(S, i));
    const want = fs_ != null ? S[fs_][0] : In.length ? S[In[0]][0] : null; if (fs_ != null) sent++;
    if (!at || at.id != id || want == null || Math.abs(at.sec - want) > 1e-6) { bad++; if (!first) first = `${id}: page ${JSON.stringify(at)} file ${want}` } }
  ck(`of 150 landings ${mins.length} were minutes of a call, and each begins there`, mins.length >= 15 && bad == 0, bad ? `${bad} differ; first: ${first}` : `${sent} at a sentence's beginning, ${mins.length - sent} at the minute's first piece (no sentence begins in it)`);
  ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
}));
wants('a call the wander goes to: it begins where the sentence it found began, within its minute', async ck => on({ hash: 's002' }, async T => {
  const got = await T.page.evaluate(async () => { const o = []; for (let k = 0; k < 120; k++) { window.__t.seekAt = null; const id = await window.__t.wander(); o.push([id, window.__t.seekAt]) } return o });
  const mins = got.filter(([id, at]) => at && at.id == id && /^r\d{3}\.\d{4}$/.test(id)); let bad = 0, first = '', sent = 0;
  for (const [id, at] of mins) { const rid = id.slice(0, 4), m = +id.slice(5), S = segs(rid), i = S.findIndex(g => Math.abs(g[0] - at.sec) < 1e-6);
    const inMin = i >= 0 && Math.floor(at.sec / 60) == m, b = inMin && begins(S, i);
    /* not at a sentence's beginning only if that lies before the minute, or more than ten seconds before the piece that was found */
    const far = inMin && !b && (S[i - 1][0] < m * 60 || S.some((g, j) => j >= i && Math.floor(g[0] / 60) == m && g[0] - S[i - 1][0] > 10 && refStart(S, j, Math.max(m * 60, g[0] - 10)) == at.sec));
    if (b) sent++; if (!inMin || !(b || far)) { bad++; if (!first) first = `${id}: ${JSON.stringify(at)}` } }
  ck(`of 120 steps ${mins.length} went to a recording, and each begins at a piece of its minute`, mins.length >= 10 && bad == 0, bad ? `${bad} wrong; first: ${first}` : `${sent} at a sentence's beginning, ${mins.length - sent} as far back as the minute or ten seconds allow`);
  ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
}));

await shotJobs();
let next = 0, failed = 0, checks = 0, passed = 0;
await Promise.all(Array.from({ length: CONC }, async () => {
  while (next < jobs.length) {
    const [name, fn] = jobs[next++], cks = [];
    try { await fn((what, ok, detail = '') => cks.push({ what, ok: !!ok, detail })) } catch (e) { cks.push({ what: 'ran', ok: false, detail: String(e).slice(0, 300) }) }
    const ok = cks.length > 0 && cks.every(c => c.ok); if (!ok) failed++; checks += cks.length; passed += cks.filter(c => c.ok).length;
    results.push({ name, ok, checks: cks });
    console.log((ok ? 'ok   ' : 'FAIL ') + name); for (const c of cks) console.log('       ' + (c.ok ? '  ' : '! ') + c.what + (c.detail ? ': ' + c.detail : ''));
  }
}));
await done();
fs.writeFileSync(path.join(here, 'results-sentence.json'), JSON.stringify(results, null, 1));
console.log(`\n${jobs.length - failed} of ${jobs.length} scenarios pass, ${passed} of ${checks} checks`);
process.exit(failed ? 1 : 0);
