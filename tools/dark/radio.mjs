// Listening with the screen off, as to a radio (Amendment 26, 11 December 2026): the rules, and the page keeping them.
//   node tools/dark/radio.mjs <archiveDir> [part of a name]     (the server of this folder must be running: see server.mjs)
// Three things the author asked for after listening on his phone with the screen dark:
//   1. left to itself in the dark, play goes only to what can be heard there, and never waits at a photograph or a phone video;
//   2. a screenshot does not say again what the screenshot before it has just said (they were taken seconds apart);
//   3. play does not stop where two ten-minute pieces of a call's sound meet (it stopped at m00565 and at m00567).
// The rules are stated here a second time in this file's own words (refAfter, heardKind) and held against the page's; then the
// page is played on stand-in devices, among them a phone that lets a page sleep once its sound has run out (PROFILES in lib.mjs),
// with the sound served a little late, as a phone's network serves it. Every piece of sound is a tone unless the server was
// started with ABE_AUD: what is checked is which seconds sound, never what is heard.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open, done, sleep } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), site = path.resolve(here, '../..');
const arch = process.argv[2], FILTER = process.argv[3] || '', CONC = Number(process.env.CONC || 2);
if (!arch) { console.error('usage: node tools/dark/radio.mjs <archiveDir> [filter]'); process.exit(2) }
const J = f => JSON.parse(fs.readFileSync(f, 'utf8')), pad = (n, w) => String(n).padStart(w, '0');
const recs = J(path.join(arch, 'r/index.json')).recordings, R = Object.fromEntries(recs.map(r => [r.id, r]));
const snd = J(path.join(arch, 'i/sound.json')), veiled = J(path.join(site, 'data/veiled.json')).ids || {};
const pub = J(path.join(site, 'data/archive.json')), IMGS = pub.images, DOCN = Math.max(...Object.keys(J(path.join(arch, 'i/doc.json')).pics).map(Number));
const rawC = {}, segs = id => rawC[id] || (rawC[id] = (() => { try { return (J(path.join(arch, 'r', id, 'voice.json')).segs || []).filter(g => !veiled[id] && !veiled[id + '.' + pad(Math.floor(g[0] / 60), 4)]) } catch (e) { return [] } })());
const hasAud = (r, sec) => !!r && (r.aud || []).includes(Math.floor(sec / 3600));
const shown = (rid, sec) => !veiled[rid] && !veiled[rid + '.' + pad(Math.floor(sec / 60), 4)];

/* ---- the sentence rule (as in sentence.mjs), to know the stretch a screenshot plays by itself ---- */
const STOP = /[.?!…।]["'”’)\]]*\s*$/, PAUSE = 0.8, CAP_SHOT = 12, LEAD = 6;
const closes = (S, i) => { const g = S[i], n = S[i + 1]; return !n || n[0] - g[1] >= PAUSE || STOP.test(g[2] || '') };
function refEnd(S, t, cap) {
  const at = S.findIndex(g => g[1] > t); if (at < 0) return 0;
  if (S[at][0] > t && (S[at][0] - t >= PAUSE || !at || closes(S, at - 1))) return 0;
  let last = 0; for (let i = at; i < S.length && S[i][1] <= t + cap; i++) { last = S[i][1]; if (closes(S, i)) return last + .3 }
  return last ? last + .3 : t + cap;
}
function refStretch(e) { /* [recording, first second, last second] of what a screenshot or line plays when nothing was heard before it */
  const [rid, t0, t1] = e, S = segs(rid), r = R[rid]; let from = Math.max(0, t0 - .6), until = t1 + .6;
  if (S.length) {
    let i = S.findIndex(g => g[0] <= t0 && g[1] > t0);
    if (i >= 0 && t0 - S[i][0] <= LEAD) { while (i > 0 && S[i - 1][0] >= t0 - LEAD && !closes(S, i - 1)) i--; const a = Math.max(0, S[i][0] - .3); if (a < from && hasAud(r, a)) from = a }
    let z = refEnd(S, t1 + .3, CAP_SHOT); if (z) { const mb = (Math.floor(t1 / 60) + 1) * 60; if (z > mb && veiled[rid + '.' + pad(mb / 60, 4)]) z = mb; until = Math.max(until, Math.min(z, r.sec)) }
  }
  return [rid, from, until];
}
/* ---- rule 2, said again: what follows on what was just heard begins where that ended; if nothing is left to say, it says nothing ---- */
function refAfter(prev, rid, from, until, S) {
  const follows = !!prev && prev.rid == rid && from >= prev.a - .05 && from < prev.b;
  if (!follows) return { from, said: false, follows };
  const more = S.length ? S.some(g => g[1] > prev.b + .2 && g[0] < until - .3) : until - prev.b >= 1.5; /* is anything spoken after what was heard? */
  if (until <= prev.b + .5 || !more) return { from, said: true, follows };
  return { from: Math.max(from, prev.b - .35), said: false, follows };
}
/* ---- rule 1, said again: what can be heard with the screen dark ---- */
function heardKind(id) { /* the kind of a thing, and whether its sound can be played from the pieces of sound */
  let m;
  if ((m = /^m(\d{5})$/.exec(id))) { const e = snd.at[+m[1]]; return e ? ['screenshot', hasAud(R[e[0]], Math.max(0, e[1] - .6)) && shown(e[0], e[1])] : ['photograph', false] }
  if ((m = /^(r\d{3})\.(\d{4})$/.exec(id))) { const r = R[m[1]]; if (!r) return ['unknown', false];
    if (r.kind == 'story' || (r.clip && r.kind != 'call')) return ['phone video', false];
    return [r.kind == 'call' ? 'call' : 'phone call or voice memo', hasAud(r, +m[2] * 60) && shown(m[1], +m[2] * 60)] }
  if (/^w\d+/.test(id)) return ['mark', false];
  const e = snd.lines[id]; return e ? ['line', hasAud(R[e[0]], Math.max(0, e[1] - .6)) && shown(e[0], e[1])] : ['line without sound', false];
}

const jobs = [], results = [];
const wants = (name, fn) => { if (!FILTER || name.includes(FILTER)) jobs.push([name, fn]) };
const late = ms => async ctx => { await ctx.route(/\/aud\//, async r => { await sleep(ms); await r.continue() }) }; /* the sound arrives as over a phone's network */
/* a record of what sounds, twenty times a second, kept in the page (it stops while the page sleeps, as it should) */
const REC = () => { const a = window.__audios[0], c = document.getElementById('clip'); window.__r = []; setInterval(() => { const s = window.__t.s; window.__r.push([Date.now(), s.cur, s.audKey, a.currentTime, !a.paused && !a.ended, document.hidden, s.playing, s.resting, window.__t.lit, window.__t.words, !!c && !c.paused && !c.muted && !c.ended, s.playMode, !!window.__t.DR.nextP]) }, 50) };
const rows = T => T.page.evaluate(() => window.__r);
/* per thing on the stage, in order: the seconds of its recording that sounded, how long it stood, its words at the end */
function things(L) {
  const out = []; let cur = null;
  for (const x of L) { const [t, id, key, ct, on, hid, playing, rest, lit, words] = x;
    if (!cur || cur.id != id) { cur = { id, t0: t, t1: t, a: null, b: null, lit: 0, words: 0, on: 0, n: 0, hid }; out.push(cur) }
    cur.t1 = t; cur.n++; cur.lit = lit; cur.words = words;
    if (on && key) { const pos = +key.split('/')[1] * 600 + ct; cur.rid = key.split('/')[0]; if (cur.a == null) cur.a = pos; cur.b = pos; cur.on++ } }
  return out;
}
/* the longest time, in seconds, that `playing` was true and nothing sounded, between two moments */
function silence(L, from, to) { let worst = 0, since = 0; for (const x of L) { if (x[0] < from || x[0] > to) continue; const sounding = x[4] || x[10]; if (sounding) since = 0; else { if (!since) since = x[0]; worst = Math.max(worst, x[0] - since) } } return worst / 1000 }
const f1 = x => x == null ? 'none' : x.toFixed(1);

/* ============ the rules against the page's, on the whole archive ============ */
wants('rule 2 on every screenshot of the document in its order: the page and this file agree, and what is repeated', async ck => {
  const doc = IMGS.filter(n => n <= DOCN), cases = []; let prev = null, before = 0, after = 0, total = 0, said = 0, follow = 0, cut = 0;
  for (const n of doc) { const e = snd.at[n]; if (!e || !R[e[0]] || !hasAud(R[e[0]], Math.max(0, e[1] - .6))) { prev = null; continue }
    const [rid, from, until] = refStretch(e), S = segs(rid), w = refAfter(prev, rid, from, until, S); total += until - from;
    cases.push([n, prev, rid, from, until, w]);
    if (w.follows) { follow++; before += Math.min(until, prev.b) - from }
    if (w.said) { said++; continue } /* what was heard stays as it was, for the one after */
    if (w.follows) { cut++; after += Math.max(0, prev.b - w.from) }
    prev = { rid, a: w.follows ? prev.a : from, b: until };
  }
  const T = await open('desktop', { hash: 's002' });
  try {
    const got = await T.page.evaluate(async C => { const o = []; for (const [n, h, rid, from, until] of C) { const v = await window.__t.voice(rid); o.push(window.__t.shotAfter(h, rid, from, until, v.segs)) } return o }, cases.map(c => c.slice(0, 5)));
    let bad = 0, first = '';
    cases.forEach((c, i) => { const w = c[5], g = got[i]; if (Math.abs(g[0] - w.from) > 1e-6 || !!g[1] != w.said || !!g[2] != w.follows) { bad++; if (!first) first = `m${pad(c[0], 5)}: page ${JSON.stringify(g)} file ${JSON.stringify(w)}` } });
    ck(`${cases.length} screenshots with sound: the page begins each where this file says`, cases.length > 3000 && bad == 0, bad ? `${bad} differ; first: ${first}` : `${follow} follow on the one before; ${cut} of them begin later, ${said} have nothing left to say`);
    ck('heard in the document\'s order, hardly a second is said twice', after < total * .01, `played each by itself: ${Math.round(total)} s, of which ${Math.round(before)} s (${Math.round(100 * before / total)} in 100) had just been said; now ${Math.round(after)} s (the third of a second each begins before the last one's end)`);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
wants('rule 1 on 300 steps drawn for the dark, and 300 drawn in sight', async ck => {
  const T = await open('desktop', { hash: 's002' });
  try {
    const dark = await T.page.evaluate(async () => { const o = []; for (let k = 0; k < 300; k++) { const g = await window.__t.draw(true); o.push(g && g.id) } return o });
    const kinds = {}, badK = [], seen = new Set(); let twice = 0, run = 0, prevK = '';
    for (const id of dark) { if (!id) { badK.push('nothing'); continue } const [k, ok] = heardKind(id); kinds[k] = (kinds[k] || 0) + 1; if (!ok) badK.push(id + ' (' + k + ')'); if (seen.has(id)) twice++; seen.add(id); if (k == prevK && k != 'screenshot') run++; prevK = k }
    ck('in the dark every step is something that can be heard', badK.length == 0, badK.length ? badK.slice(0, 5).join(', ') : Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', '));
    ck('and the wander\'s own rules hold there: nothing twice, never the same kind twice running (screenshots excepted)', twice == 0 && run == 0, `${twice} twice, ${run} runs`);
    ck('and it is still several kinds of thing', Object.keys(kinds).length >= 3, Object.keys(kinds).join(', '));
    const lit = await T.page.evaluate(async () => { const o = []; for (let k = 0; k < 300; k++) { const g = await window.__t.draw(false); o.push(g && g.id) } return o });
    const k2 = {}; for (const id of lit) if (id) { const [k] = heardKind(id); k2[k] = (k2[k] || 0) + 1 }
    ck('in sight the wander goes to everything, as before', ['photograph', 'phone video', 'screenshot', 'call'].every(k => k2[k] > 0), Object.entries(k2).map(([k, n]) => `${n} ${k}`).join(', '));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});

/* ============ the page, played ============ */
/* m00564 to m00568 stand in the document one after another; their sound lies round second 7800 of r038, where its piece 012 ends
   and 013 begins. On 11 December 2026 play stopped at m00565 and at m00567 with the screen dark. */
const JOIN = [564, 565, 566, 567, 568].map(n => ({ n, id: 'm' + pad(n, 5), own: refStretch(snd.at[n]) }));
for (const prof of ['desktop', 'android', 'android-sleepy', 'iphone-sleepy', 'android-15', 'android-15-now', 'nothing-phone-1']) for (const dark of prof == 'desktop' ? [false] : [true]) {
  wants(`the document across the join of two pieces of sound (m00564 to m00568), ${dark ? 'screen dark' : 'in sight'}, sound 700 ms late | ${prof}`, async ck => {
    const T = await open(prof, { hash: 's002', routes: late(700) });
    try {
      await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay()); await T.page.evaluate(REC);
      await T.page.evaluate(id => { window.__t.ctx = { kind: 'pics' }; return window.__t.go(id, { keep: 1, play: 1 }) }, JOIN[0].id);
      await T.until(s => s.shotLive, 8000); await sleep(1500); const tD = Date.now(); if (dark) await T.hide();
      const t0 = Date.now(); while (Date.now() - t0 < 112000 && !T.asleep) { await sleep(500); if (!T.asleep && (await T.s()).cur == 'm00569') break }
      ck('the device never found the page silent long enough to put it to sleep', T.slept == 0, T.slept ? `asleep after ${((Date.now() - tD) / 1000).toFixed(0)} s in the dark` : '');
      if (T.asleep) { await T.show(); await sleep(500) }
      const L = await rows(T), X = things(L), by = Object.fromEntries(X.map(x => [x.id, x])), s = await T.s();
      if (/^android-15|^nothing/.test(prof)) { const rf = await T.refused(); ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused, the first after ${rf[0][2]} ms of nothing` : '') }
      ck('every picture had its turn, in order, and play never stopped or waited', JOIN.every(j => by[j.id]) && X.filter(x => /^m0056[4-8]$/.test(x.id)).map(x => x.id).join() == JOIN.map(j => j.id).join() && !L.some(x => !x[6] || x[7]), X.map(x => x.id).join(' ') + (s.playing ? '' : ' (stopped at ' + s.cur + ')'));
      let prev = null; const rep = [], gaps = [], ends = [], beg = [];
      for (const j of JOIN) { const x = by[j.id]; if (!x || x.a == null) { rep.push(j.id + ' made no sound'); continue }
        const w = refAfter(prev, j.own[0], j.own[1], j.own[2], segs(j.own[0]));
        if (prev && x.a < prev.b - .6) rep.push(`${j.id} began at ${f1(x.a)}, ${f1(prev.b - x.a)} s before the end of the one before`);
        if (Math.abs(x.a - w.from) > .5) beg.push(`${j.id} began at ${f1(x.a)}, should at ${f1(w.from)}`);
        if (j.n < 568 && Math.abs(x.b - j.own[2]) > .6) ends.push(`${j.id} ended at ${f1(x.b)}, should at ${f1(j.own[2])}`);
        if (j.n < 568 && x.lit < x.words) gaps.push(`${j.id}: ${x.lit} of ${x.words} words lit`);
        prev = { rid: j.own[0], a: w.follows ? prev.a : j.own[1], b: x.b };
      }
      ck('nothing is said twice', rep.length == 0, rep.join('; ') || JOIN.map(j => by[j.id] && `${j.n}: ${f1(by[j.id].a)} to ${f1(by[j.id].b)}`).join(', '));
      ck('each begins where it should (its own beginning, or where the one before ended)', beg.length == 0, beg.join('; '));
      ck('each ends where its sentence ends', ends.length == 0, ends.join('; '));
      ck('every word of each caption was lit by its end', gaps.length == 0, gaps.join('; '));
      const sil = silence(L, tD + 500, L[L.length - 1][0]);
      ck('no silence longer than a second and a half, the join included', sil <= 1.5, `longest ${sil.toFixed(2)} s`);
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    } finally { await T.close() }
  });
}
/* a picture whose words were all said under the one before it: found in the archive, the first three with a neighbour after them */
const nextSays = (prev, e) => { const [rid, from, until] = refStretch(e); return !refAfter(prev, rid, from, until, segs(rid)).said };
const SAID = (() => { const doc = IMGS.filter(n => n <= DOCN), out = []; let prev = null, pn = 0;
  for (let i = 0; i < doc.length && out.length < 3; i++) { const n = doc[i], e = snd.at[n]; if (!e || !hasAud(R[e[0]], Math.max(0, e[1] - .6))) { prev = null; continue }
    const [rid, from, until] = refStretch(e), w = refAfter(prev, rid, from, until, segs(rid));
    if (w.said) { if (pn == doc[i - 1] && snd.at[doc[i + 1]] && doc[i + 1] == n + 1 && !out.some(o => Math.abs(o.n - n) < 40) && e.length < 5 && snd.at[pn].length < 5 && snd.at[doc[i + 1]].length < 5 /* three pictures placed by their words: one placed by its clock (a fifth value, since 14 December 2026) can stand a few seconds before its neighbour in the document, and the scenario begins play at the picture before */ && nextSays(prev, snd.at[doc[i + 1]]) /* and the picture after it has something left to say: the scenario waits for its sound (since the hearing of 23 December 2026 the second case found, m00174, was followed by another picture with nothing left to say) */) out.push({ before: pn, n, next: doc[i + 1], prev: { ...prev } }); continue }
    prev = { rid, a: w.follows ? prev.a : from, b: until }; pn = n }
  return out })();
for (const [k, c] of SAID.entries()) for (const dark of k == 0 ? [false, true] : [false]) {
  wants(`a picture whose words were all said under the one before (m${pad(c.n, 5)}), ${dark ? 'screen dark' : 'in sight'} | ${dark ? 'android-sleepy' : 'desktop'}`, async ck => {
    const T = await open(dark ? 'android-sleepy' : 'desktop', { hash: 's002', routes: late(300) });
    try {
      const A = 'm' + pad(c.before, 5), B = 'm' + pad(c.n, 5), C = 'm' + pad(c.next, 5);
      await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay()); await T.page.evaluate(REC);
      await T.page.evaluate(id => { window.__t.ctx = { kind: 'pics' }; return window.__t.go(id, { keep: 1, play: 1 }) }, A);
      await T.until(s => s.shotLive, 8000); await sleep(800); if (dark) await T.hide();
      const t0 = Date.now(); let seenC = false; while (Date.now() - t0 < 75000 && !T.asleep) { await sleep(300); const s = await T.s(); if (s.cur == C && s.shotLive) { seenC = true; await sleep(1200); break } if (s.cur != A && s.cur != B && s.cur != C) break }
      if (T.asleep) { await T.show(); await sleep(400) }
      const L = await rows(T), X = things(L), b = X.find(x => x.id == B), a = X.find(x => x.id == A), cc = X.find(x => x.id == C);
      ck('it had its turn after the one before, and the next one after it', !!a && !!b && seenC, X.map(x => x.id).join(' '));
      if (b) {
        ck('it says nothing: its words were heard a moment ago', b.on <= 2, `${b.on} samples with sound`);
        const stood = (b.t1 - b.t0) / 1000;
        ck(dark ? 'in the dark it stands only for a moment' : 'it stands about two seconds, with all its words', dark ? stood < 1.6 : stood > 1.4 && stood < 3.6 && b.lit == b.words, `${stood.toFixed(2)} s, ${b.lit} of ${b.words} words`);
        if (cc && cc.a != null && a && a.b != null) ck('the one after it carries on from what was heard, and does not go back', cc.a >= a.b - .6, `the one before ended at ${f1(a.b)}, the one after began at ${f1(cc.a)}`);
      }
      ck('the device never put the page to sleep', T.slept == 0, '');
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    } finally { await T.close() }
  });
}
wants('a picture somebody goes back to says its own stretch from its beginning | desktop', async ck => {
  const T = await open('desktop', { hash: 's002' });
  try {
    await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay()); await T.page.evaluate(REC);
    await T.page.evaluate(() => { window.__t.ctx = { kind: 'pics' }; return window.__t.go('m00566', { keep: 1, play: 1 }) });
    await T.until(s => s.shotLive, 8000); await sleep(9000); /* over the join, into piece 013 */
    await T.page.locator('#bprev').click(); await T.until(s => s.cur == 'm00565' && s.shotLive, 8000); await sleep(1200);
    await T.page.locator('#bnext').click(); await T.until(s => s.cur == 'm00566' && s.shotLive, 8000); await sleep(1200);
    const X = things(await rows(T)), own5 = refStretch(snd.at[565]), own6 = refStretch(snd.at[566]);
    ck('Previous: the picture before plays from its own beginning', X[1] && X[1].id == 'm00565' && Math.abs(X[1].a - own5[1]) < .5, X[1] ? `${X[1].id} began at ${f1(X[1].a)}, its own beginning is ${f1(own5[1])}` : 'not reached');
    ck('Next: and this one from its own beginning again, although it was heard a moment ago', X[2] && X[2].id == 'm00566' && Math.abs(X[2].a - own6[1]) < .5, X[2] ? `${X[2].id} began at ${f1(X[2].a)}, its own beginning is ${f1(own6[1])}` : 'not reached');
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});

/* left to itself, a silent thing on the stage, and the screen goes dark: before, it waited there until the page was seen */
for (const prof of ['desktop', 'android', 'iphone', 'android-sleepy', 'iphone-sleepy', 'android-15', 'android-15-now', 'nothing-phone-1']) for (const [what, id] of [['a photograph', 'm06003'], ['a phone video', 'r108.0000'], ['a screenshot with its sound', 'm00560']]) {
  if (what == 'a phone video' && !/^(android|iphone)$/.test(prof)) continue;
  if (what == 'a screenshot with its sound' && !/^android/.test(prof)) continue; /* the landing: play pressed on a thing with words and sound, then the screen off */
  wants(`left to itself at ${what}, the screen goes dark: it goes on to what can be heard, 40 s | ${prof}`, async ck => {
    const T = await open(prof, { hash: 's002', query: 't_drift=6', routes: late(500) });
    try {
      await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay()); await T.page.evaluate(REC);
      await T.page.evaluate(id => window.__t.go(id, { drift: 1, play: 1 }), id); await sleep(1800);
      const tD = Date.now(); await T.hide();
      const t0 = Date.now(); while (Date.now() - t0 < 40000 && !T.asleep) await sleep(400);
      /* One picture in forty has a sound of 36 seconds or more (the longest is 75), and a sentence that is being said is heard to
         its end: when the wander's first step lands on such a picture, forty seconds show one thing and not two, and this
         scenario failed about one run of the whole file in three for that alone (found on 23 December 2026). It is then given
         the time to reach a second thing; everything else is asked of it as before. */
      if (what == 'a photograph') { const t1 = Date.now(); while (Date.now() - t1 < 45000 && !T.asleep && things((await rows(T)).filter(x => x[0] >= tD)).filter(x => x.id != id).length < 2) await sleep(1000) }
      ck('the device never found the page silent long enough to put it to sleep', T.slept == 0, T.slept ? `asleep ${((Date.now() - tD) / 1000).toFixed(0)} s after the screen went dark` : '');
      if (T.asleep) { await T.show(); await sleep(400) }
      const L = (await rows(T)).filter(x => x[0] >= tD), X = things(L).filter(x => x.id != id), first = L.find(x => x[4]);
      ck('a sound within four seconds of the dark', !!first && first[0] - tD < 4000, first ? `${((first[0] - tD) / 1000).toFixed(1)} s` : 'none');
      const kinds = X.map(x => heardKind(x.id)), bad = X.filter((x, i) => !kinds[i][1]).map(x => x.id);
      /* a phone video with sound is no longer left at once: since 16 December 2026 it is heard to its end from its own sound (Amendment 33; clips.mjs), eighteen of the forty seconds here, and then the wander goes on */
      ck('everything it went to in the dark can be heard there', X.length >= (what == 'a photograph' ? 2 : 1) && bad.length == 0, X.map((x, i) => `${x.id} (${kinds[i][0]})`).join(', '));
      if (what == 'a phone video') { const mine = L.filter(x => x[1] == id || x[2] == id), gone = L.find(x => x[0] > tD && !mine.includes(x)); ck('the phone video itself was heard on in the dark before the work went on', !!gone && gone[0] - tD > 12000, gone ? `left ${((gone[0] - tD) / 1000).toFixed(1)} s after the screen went dark` : 'never left') }
      if (/^android-15|^nothing/.test(prof)) { const rf = await T.refused(); ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused, the first after ${rf[0][2]} ms of nothing` : '') }
      ck('it never waited and never stopped', !L.some(x => !x[6] || x[7]), (L.find(x => !x[6] || x[7]) || []).slice(1, 8).join(' '));
      const on = L.filter(x => x[0] > tD + 4000), frac = on.filter(x => x[4]).length / Math.max(1, on.length), sil = silence(L, tD + 4000, L[L.length - 1][0]);
      ck('heard nearly all the time, with no silence longer than two and a half seconds', frac > .8 && sil <= 2.5, `${Math.round(frac * 100)} in 100 of the time; longest silence ${sil.toFixed(2)} s`);
      ck('the next thing was drawn while the last was still heard', L.some(x => x[12]), '');
      const longest = Math.max(...X.filter(x => /^r/.test(x.id)).map(x => (x.t1 - x.t0) / 1000), 0);
      ck('a call still gives way after its stretch (6 s here, and a sentence\'s end)', longest <= 6 + 20 + 4, `longest stay on a recording ${longest.toFixed(1)} s`);
      await T.show(); await sleep(2500); const s = await T.s();
      ck('seen again, it is playing', s.playing, `playing ${s.playing} cur ${s.cur} rest '${s.resting}'`);
      await T.page.evaluate(() => window.__t.go('m00008', { play: 1 })); await sleep(300);
      ck('a thing somebody then chooses ends what was drawn ahead', await T.page.evaluate(() => !window.__t.DR.nextP && !window.__t.s.drift), '');
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    } finally { await T.close() }
  });
}
for (const [what, opts] of [['the sound switched off', { sound: false }], ['censored', { raw: false }]]) {
  wants(`left to itself in the dark with ${what}: nothing can be heard, so it waits as before | android`, async ck => {
    const T = await open('android', { hash: 's002', query: 't_drift=6', ...opts });
    try {
      await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay());
      await T.page.evaluate(() => window.__t.go('m06003', { drift: 1, play: 1 })); await sleep(1500); await T.hide(); await sleep(5000);
      let s = await T.s(); ck('waits in the dark where it is', !s.playing && s.resting == 'dark' && s.cur == 'm06003', `playing ${s.playing} rest '${s.resting}' cur ${s.cur}`);
      await T.show(); await sleep(2000); s = await T.s(); ck('goes on when it is seen', s.playing, `playing ${s.playing} cur ${s.cur}`);
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    } finally { await T.close() }
  });
}
/* until 14 December 2026 a picture somebody chose waited here ("a list is not the wander"). Since Amendment 31 a list goes on in the
   dark to its next thing that can be heard, and waits only where it holds none: list.mjs has the whole of it */
wants('a picture somebody chose, silent, in the dark: its list goes on to the next thing that can be heard | android', async ck => {
  const T = await open('android', { hash: 's002' });
  try {
    await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay());
    await T.page.evaluate(() => { window.__t.ctx = { kind: 'pics' }; return window.__t.go('m06003', { keep: 1, play: 1 }) }); await sleep(1500); await T.hide(); await sleep(5000);
    let s = await T.s(); ck('it went on to something that can be heard, and plays', s.playing && !s.resting && s.cur != 'm06003' && heardKind(s.cur)[1], `playing ${s.playing} rest '${s.resting}' cur ${s.cur}`);
    await T.show(); await sleep(2000); s = await T.s(); ck('seen again, it is playing', s.playing, `playing ${s.playing} cur ${s.cur}`);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
/* until 17 December 2026 it waited there; by the author's word such a list hands over to the work left to itself (Amendment 34) */
wants('a picture somebody chose, silent, in a list with nothing to hear: in the dark the work goes on by itself | android', async ck => {
  const T = await open('android', { hash: 's002' });
  try {
    await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay());
    await T.page.evaluate(() => { window.__t.ctx = { kind: 'list', list: ['m06003', 'm06004', 'm06005'] }; return window.__t.go('m06003', { keep: 1, play: 1 }) }); await sleep(1500); await T.hide();
    ck('it leaves the list for something that sounds', await T.until(s => s.playing && s.drift && !/^m0600[345]$/.test(s.cur) && (!s.aPaused || !s.cPaused), 12000), JSON.stringify(await T.s()).slice(0, 200)); await sleep(4000);
    let s = await T.s(); ck('it never waited', s.playing && !s.resting, `playing ${s.playing} rest '${s.resting}' cur ${s.cur}`);
    await T.show(); await sleep(2000); s = await T.s(); ck('seen again, it plays on where the work took it', s.playing && !/^m0600[345]$/.test(s.cur), `playing ${s.playing} cur ${s.cur}`);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
/* a call heard in the dark, over the end of a ten-minute piece, the next piece 700 ms away: before, the piece ended into silence */
for (const prof of ['android-sleepy', 'iphone-sleepy', 'android-15', 'android-15-now', 'nothing-phone-1']) {
  wants(`a call in the dark across the end of a ten-minute piece, sound 700 ms late | ${prof}`, async ck => {
    const T = await open(prof, { hash: 'r001.0009', routes: late(700) });
    try {
      await T.play(); await T.until(s => s.audioLive || s.vidLive === true, 15000); await sleep(600); await T.page.evaluate(REC);
      await T.hide(); await sleep(1500); await T.page.evaluate(() => window.__t.seek(588)); await sleep(800);
      const t0 = Date.now(); while (Date.now() - t0 < 22000 && !T.asleep) await sleep(400);
      ck('the device never put the page to sleep at the join', T.slept == 0, '');
      if (T.asleep) { await T.show(); await sleep(400) }
      const L = await rows(T), s = await T.s(), sil = silence(L, t0, L[L.length - 1][0]);
      if (/^android-15|^nothing/.test(prof)) { const rf = await T.refused(); ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused, the first after ${rf[0][2]} ms of nothing` : '') }
      ck('it is past the join and heard', s.playing && s.playPos > 603 && s.audKey == 'r001/1' && !s.aPaused, `pos ${s.playPos.toFixed(1)} key ${s.audKey} playing ${s.playing} rest '${s.resting}'`);
      ck('no silence longer than a second at the join', sil <= 1, `longest ${sil.toFixed(2)} s`);
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    } finally { await T.close() }
  });
}

/* ---- run ---- */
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
fs.writeFileSync(path.join(here, 'results-radio.json'), JSON.stringify(results, null, 1));
console.log(`\n${jobs.length - failed} of ${jobs.length} scenarios pass, ${passed} of ${checks} checks`);
process.exit(failed ? 1 : 0);
