// A story or a phone video is heard from its own sound in the dark (Amendment 33, 16 December 2026): the rule, and the page keeping it.
//   node tools/dark/clips.mjs <archiveDir> [part of a name]    (the server of this folder must be running: see server.mjs)
// What the author did on his phone: Browse, Instagram, the first picture of the first highlight; it played, and he switched the
// screen off at once. Play stopped. The same in Screenshots. His guess was that play stops when it begins at a picture without
// sound. What it was: a list somebody chose goes on in the dark to its next thing that can be heard (Amendment 31), and neither
// list held one. The 395 screenshots of that part say nothing at all. The highlight is 4 pictures and 96 clips, 92 of them with
// sound, and a phone starts no video in the dark, so until that day no clip counted as something that can be heard there. Since
// then a clip that holds sound is heard from that sound (the page decodes it out of the clip it has in memory and plays it with
// the element that plays the pieces of the calls), and gives it back to the video when the page is seen. A list with nothing
// to hear waited where it was (Amendment 20, the author's rule of 9 December). Told so, he decided on 17 December that such a
// list hands over to the work left to itself when the screen goes dark (Amendment 34): the last block here.
// The rule is stated here a second time in this file's own words (canBeHeard, nextHeard) and held against the page's; then the
// page is played on stand-in devices, and every part of Browse is entered by its first tile with the screen dark at once.
// Every clip is a stand-in with a tone in it, unless the server was started with ABE_CLIPS=<folder> and this file too: then the
// real clips in that folder are decoded as well (what is checked: that sound comes out of them, never what is heard).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open, done, sleep } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), site = path.resolve(here, '../..');
const arch = process.argv[2], FILTER = process.argv[3] || '', CONC = Number(process.env.CONC || 2), REAL = process.env.ABE_CLIPS || '';
if (!arch) { console.error('usage: node tools/dark/clips.mjs <archiveDir> [filter]'); process.exit(2) }
const J = f => JSON.parse(fs.readFileSync(f, 'utf8')), pad = (n, w) => String(n).padStart(w, '0');
const R = Object.fromEntries(J(path.join(arch, 'r/index.json')).recordings.map(r => [r.id, r]));
const snd = J(path.join(arch, 'i/sound.json')), stories = J(path.join(arch, 'i/stories.json')), veiled = J(path.join(site, 'data/veiled.json')).ids || {};
const seeds = (() => { const o = {}; for (const s of J(path.join(site, 'data/seeds-2021.json'))) if (s.shot) o[+s.shot] = s.id; return o })();

/* ---- the rule, said again ---- */
const hasAud = (r, sec) => !!r && (r.aud || []).includes(Math.floor(sec / 3600));
const shown = (rid, sec) => !veiled[rid] && !veiled[rid + '.' + pad(Math.floor(sec / 60), 4)];
const moment = e => !!e && hasAud(R[e[0]], Math.max(0, e[1] - .6)) && shown(e[0], e[1]);
const isClip = r => !!r && r.kind == 'story' && !!r.clip;
function canBeHeard(id) { /* out of sight: a picture or a line with its moment of sound; a minute whose sound lies in the pieces; a clip that holds sound and lies on the branch */
  let m; if (veiled[id]) return false;
  if ((m = /^m(\d{5})$/.exec(id))) { const sd = seeds[+m[1]]; return moment(sd && snd.lines[sd] || snd.at[+m[1]]) }
  if ((m = /^(r\d{3})(?:\.(\d{4}))?$/.exec(id))) { const r = R[m[1]]; if (!r || veiled[m[1]] || veiled[m[1] + '.' + (m[2] || '0000')]) return false;
    return isClip(r) ? !!r.at && r.audio !== false : hasAud(r, +(m[2] || 0) * 60) }
  if (/^s\d+/.test(id)) return moment(snd.lines[id]);
  return false;
}
function nextHeard(L, id, d = 1) { const i = L.indexOf(id), n = L.length; for (let k = 1; k < n; k++) { const x = L[(((i + d * k) % n) + n) % n]; if (canBeHeard(x)) return x } return '' }
const chain = (L, first, n) => { const o = []; let x = canBeHeard(first) ? first : nextHeard(L, first); for (let k = 0; k < n && x; k++) { o.push(x); x = nextHeard(L, x) } return o };
const HL = k => stories.stories.filter(s => s.hl == k).sort((a, b) => a.pos - b.pos).map(s => /^r/.test(s.id) ? s.id + '.0000' : s.id);
const HA = HL('A'), HB = HL('B');

const jobs = [], results = [];
const wants = (name, fn) => { if (!FILTER || name.includes(FILTER)) jobs.push([name, fn]) };
/* twenty times a second: [when, the thing, the sound plays, hidden, playing, resting, the clip is heard from its sound, the video plays, the sound's second, the video's second] */
const REC = () => { const a = window.__audios[0], v = document.getElementById('clip'); window.__r = []; setInterval(() => { const s = window.__t.s; window.__r.push([Date.now(), s.cur, !a.paused && !a.ended, document.hidden, s.playing, s.resting, s.clipSnd, !v.paused && !v.ended, a.currentTime, v.currentTime]) }, 50) };
const rows = T => T.page.evaluate(() => window.__r);
const order = L => { const o = []; for (const x of L) if (o[o.length - 1] != x[1]) o.push(x[1]); return o };
function silence(L, from) { let worst = 0, since = 0; for (const x of L) { if (x[0] < from) continue; if (x[2] || x[7]) since = 0; else { if (!since) since = x[0]; worst = Math.max(worst, x[0] - since) } } return worst / 1000 }
const PHONES = /^(android|iphone|nothing)/;
/* a tile of a part of Browse, tapped as a finger taps it */
async function tap(T, sel, i = 0) { await T.page.waitForSelector(sel, { state: 'attached', timeout: 25000 }); await sleep(500); const t = T.page.locator(sel).nth(i); await t.scrollIntoViewIfNeeded(); const id = await t.getAttribute('data-id'); if (T.profile == 'desktop') await t.click(); else await t.tap(); return /^r\d{3}$/.test(id) ? id + '.0000' : id }
const listOf = T => T.page.evaluate(() => { const c = window.__t.ctx; return c.kind == 'list' ? c.list.slice() : c.kind == 'pics' ? window.__t.picIds().map(n => 'm' + String(n).padStart(5, '0')) : null });
const made = T => T.page.evaluate(() => Object.values(window.__wav).filter(b => b.size > 5e5).length); /* the sounds made of clips (the soundless sound under the work is a WAV too, a third of a megabyte) */
const st = s => `playing ${s.playing} mode ${s.playMode} cur ${s.cur} rest '${s.resting}' sound ${!s.aPaused}@${s.aT.toFixed(1)} video ${!s.cPaused}@${s.cT.toFixed(1)} from-its-sound ${s.clipSnd}`;

/* ============ the rule against the page's ============ */
wants('the rule on every story and phone video, and from every thing of the two highlights: the page and this file agree', async ck => {
  const T = await open('desktop', { hash: 'browse/instagram' });
  try {
    await T.page.waitForSelector('#bbody [data-list="igA"]', { state: 'attached', timeout: 25000 }); await T.page.evaluate(() => window.__t.needSound());
    const clips = Object.values(R).filter(isClip).map(r => r.id + '.0000');
    const got = await T.page.evaluate(L => L.map(id => window.__t.heardId(id)), clips), bad = clips.filter((id, i) => got[i] != canBeHeard(id));
    ck(`${clips.length} clips: the page calls the same ones heard`, clips.length > 300 && bad.length == 0, bad.length ? `${bad.length} differ, first ${bad[0]}` : `${clips.filter(canBeHeard).length} can be heard in the dark, ${clips.filter(x => !canBeHeard(x)).length} were recorded without sound`);
    for (const [k, L] of [['A', HA], ['B', HB]]) {
      const page = await T.page.evaluate(k => [...new Set([...document.querySelectorAll('#bbody [data-list="ig' + k + '"]')].map(b => b.dataset.id))], k);
      const pg = await T.page.evaluate(L => { window.__t.ctx = { kind: 'list', list: L }; const o = []; for (const id of L) o.push(window.__t.nextFrom(id, true, 1), window.__t.nextFrom(id, true, -1), window.__t.nextFrom(id, false, 1)); return o }, L);
      let wrong = 0, first = ''; L.forEach((id, i) => { const want = [nextHeard(L, id, 1), nextHeard(L, id, -1), L[(i + 1) % L.length]], have = pg.slice(i * 3, i * 3 + 3); if (want.join() != have.join()) { wrong++; if (!first) first = `${id}: page ${have.join(' ')} file ${want.join(' ')}` } });
      ck(`highlight ${k}: ${L.length} things, and from each the page goes on to the thing this file names, forward and back`, L.length > 20 && wrong == 0 && page.every(x => L.includes(/^r\d{3}$/.test(x) ? x + '.0000' : x)), wrong ? `${wrong} differ; first: ${first}` : `${L.filter(canBeHeard).length} can be heard, ${L.filter(x => !canBeHeard(x)).length} cannot (${L.filter(x => /^m/.test(x)).length} pictures)`);
    }
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});

/* ============ what he did ============ */
for (const prof of ['nothing-phone-1', 'android', 'android-first', 'android-15', 'android-sleepy', 'iphone', 'desktop']) wants(`Instagram, the first picture of the first highlight, the screen off at once, 50 s: it goes on through the stories that have sound | ${prof}`, async ck => {
  const T = await open(prof, { hash: 'browse/instagram' });
  try {
    const first = await tap(T, '#bbody [data-list="igA"]'); await sleep(150); await T.page.evaluate(REC); const tD = Date.now(); await T.hide();
    ck('the tile is the highlight\'s first thing, a picture that says nothing', first == HA[0] && !canBeHeard(first), first);
    const t0 = Date.now(); while (Date.now() - t0 < 50000 && !T.asleep) await sleep(400);
    ck('the device never found the page silent long enough to put it to sleep', T.slept == 0, T.slept ? `asleep ${((Date.now() - tD) / 1000).toFixed(0)} s after the screen went dark` : '');
    if (T.asleep) { await T.show(); await sleep(400) }
    const X = (await rows(T)).filter(x => x[0] >= tD), seen = order(X), went = seen.filter(x => x != first), want = chain(HA, first, went.length);
    ck('it never waited and never stopped', !X.some(x => !x[4] || x[5]), (X.find(x => !x[4] || x[5]) || []).join(' '));
    ck('it went on, story after story, to those that have sound and to nothing else, in the highlight\'s order', went.length >= 2 && went.join() == want.join(), `went ${seen.join(' ')}; the rule says ${want.join(' ')}`);
    const on = X.filter(x => x[0] > tD + 4000), frac = on.filter(x => x[2]).length / Math.max(1, on.length), sil = silence(X, tD + 4000);
    ck('heard nearly all the time, with no silence longer than three seconds', frac > .8 && sil <= 3, `${Math.round(frac * 100)} in 100 of the time; longest silence ${sil.toFixed(2)} s`);
    const other = X.filter(x => x[2] && !x[6]).length; /* a sound that begins is seen for an instant before the page says whose it is: a tenth of a second for each thing at most */
    ck('what was heard came from the clips\' own sound, and no video ran in the dark', X.some(x => x[2] && x[6]) && other <= 3 * (went.length + 1) && !X.some(x => x[7]), `${other * 50} ms of a sound not yet named in ${went.length} steps, ${X.filter(x => x[7]).length} moments of a video running`);
    if (/^android-15|^nothing/.test(prof)) { const rf = await T.refused(); ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused` : '') }
    const b = await T.s(); await T.show(); const m = (await rows(T)).length; await sleep(3000); const s = await T.s(), Y = (await rows(T)).slice(m);
    ck('seen again, the video plays, at the second its sound had reached', s.playing && s.playMode == 'clip' && !s.cPaused && s.aPaused && !s.clipSnd && (s.cur != b.cur || (s.cT >= b.aT - .6 && s.cT <= b.aT + 4.5)), `before: ${st(b)}; after: ${st(s)}`);
    ck('and never two sounds at once', Y.filter(x => x[2] && x[7]).length <= 2, `${Y.filter(x => x[2] && x[7]).length * 50} ms of both`);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});

/* a story that is playing as a video when the screen goes dark */
for (const prof of ['nothing-phone-1', 'android', 'android-first', 'android-pend', 'android-15', 'iphone', 'iphone-first', 'iphone-late-a', 'iphone-late-b']) wants(`a story with sound plays as a video, the screen goes dark in its fourth second: its sound goes on from that second, and the next story after it | ${prof}`, async ck => {
  const T = await open(prof, { hash: 'browse/instagram' });
  try {
    const i = HA.findIndex(canBeHeard), id = await tap(T, '#bbody [data-list="igA"]', i);
    ck('it plays as a video', id == HA[i] && await T.until(s => s.cur == id && s.playMode == 'clip' && !s.cPaused && s.cT > 3, 20000), st(await T.s())); await T.page.evaluate(REC); await sleep(300);
    const b = await T.s(), tD = Date.now(); await T.hide(); const got = await T.until(s => s.clipSnd && !s.aPaused && s.aT > b.cT, 5000), a = await T.s();
    ck('within moments its own sound is heard, from the second the video had reached', got && a.aT >= b.cT - .3 && a.aT <= b.cT + 3 && a.cPaused && a.cur == id, `video at ${b.cT.toFixed(1)} s when the screen went dark; then ${st(a)}`);
    const nx = nextHeard(HA, id); ck('at its end the next story with sound is heard (' + nx + ')', await T.until(s => s.cur == nx && s.clipSnd && !s.aPaused && s.aT > .5, 30000), st(await T.s()));
    const X = (await rows(T)).filter(x => x[0] >= tD); ck('it never waited, and the silence at the hand-over and between the two was short', !X.some(x => !x[4] || x[5]) && silence(X, tD) <= 2.5, `longest silence ${silence(X, tD).toFixed(2)} s`);
    if (/^android-15|^nothing/.test(prof)) { const rf = await T.refused(); ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused` : '') }
    await sleep(2500); const c = await T.s(); await T.show(); const m = (await rows(T)).length; await sleep(3000); const s = await T.s(), Y = (await rows(T)).slice(m);
    ck('seen again in the middle of it, the video plays from where its sound was', s.playing && s.playMode == 'clip' && s.cur == nx && !s.cPaused && s.aPaused && !s.clipSnd && s.cT >= c.aT - .6 && s.cT <= c.aT + 4.5, `before: ${st(c)}; after: ${st(s)}`);
    ck('and never two sounds at once', Y.filter(x => x[2] && x[7]).length <= 2, `${Y.filter(x => x[2] && x[7]).length * 50} ms of both`);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
/* a desktop plays a video on in a hidden tab and is left alone; what begins there afterwards is heard from its sound */
wants('a hidden tab on a desktop: the video that plays goes on as it is, the story after it is heard from its sound, and seen again it is a video | desktop', async ck => {
  const T = await open('desktop', { hash: 'browse/instagram' });
  try {
    const i = HA.findIndex(canBeHeard), id = await tap(T, '#bbody [data-list="igA"]', i); await T.until(s => s.cur == id && s.playMode == 'clip' && !s.cPaused && s.cT > 2, 20000); await T.page.evaluate(REC);
    await T.hide(); await sleep(3000); let s = await T.s(); ck('the video goes on in the hidden tab', s.playing && !s.cPaused && !s.clipSnd && s.aPaused && s.cur == id, st(s));
    const nx = nextHeard(HA, id); ck('the next story begins there from its sound', await T.until(s => s.cur == nx && s.clipSnd && !s.aPaused, 30000), st(await T.s()));
    await sleep(1500); await T.show(); await sleep(2500); s = await T.s(); ck('seen again, it is a video', s.playing && !s.cPaused && s.aPaused && !s.clipSnd && s.cur == nx, st(s));
    const X = await rows(T); ck('never two sounds at once', X.filter(x => x[2] && x[7]).length <= 2, `${X.filter(x => x[2] && x[7]).length * 50} ms of both`);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
/* in sight nothing has changed */
wants('in sight the highlight shows every thing, the pictures too, and a story is a video with its own sound | android', async ck => {
  const T = await open('android', { hash: 'browse/instagram' });
  try {
    const first = await tap(T, '#bbody [data-list="igA"]'); await T.page.evaluate(REC);
    ck('the third thing comes in its turn, as a video', await T.until(s => s.cur == HA[2] && s.playMode == 'clip' && !s.cPaused && s.cT > 1, 40000), st(await T.s()));
    const X = await rows(T), o = order(X); ck('in the highlight\'s order, nothing passed over', first == HA[0] && o.join() == HA.slice(0, 3).join(), o.join(' '));
    ck('nothing was heard from a clip\'s decoded sound, and none was made', !X.some(x => x[6]) && await made(T) == 0, `${await made(T)} made`);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});

/* ============ the lock screen ============ */
wants('pause and play on the lock screen while a story is heard from its sound: it goes on from the same second | nothing-phone-1', async ck => {
  const T = await open('nothing-phone-1', { hash: 'browse/instagram' });
  try {
    const i = HA.findIndex(canBeHeard), id = await tap(T, '#bbody [data-list="igA"]', i); await T.until(s => s.playMode == 'clip' && !s.cPaused && s.cT > 1.5, 20000); await T.hide();
    ck('heard from its sound', await T.until(s => s.clipSnd && !s.aPaused, 5000), st(await T.s())); await sleep(3000);
    await T.page.evaluate(() => window.__ms.pause()); await sleep(400); const p = await T.s(); ck('paused', !p.playing && p.aPaused && p.cPaused && !p.resting, st(p)); await sleep(3000);
    await T.page.evaluate(() => window.__ms.play()); const ok = await T.until(s => s.playing && s.clipSnd && !s.aPaused && s.aT > p.aT + .2, 5000), s = await T.s();
    ck('play: the same story, from the second it was paused at', ok && s.cur == id && s.aT < p.aT + 3.5 && s.cPaused, `paused at ${p.aT.toFixed(1)} s; now ${st(s)}`);
    const rf = await T.refused(); ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused` : '');
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
for (const prof of ['android', 'nothing-phone-1']) wants(`Next and Previous on a lock screen go to the stories that have sound, forward and back | ${prof}`, async ck => {
  const T = await open(prof, { hash: 'browse/instagram' });
  try {
    const i = HA.findIndex(canBeHeard), id = await tap(T, '#bbody [data-list="igA"]', i); await T.until(s => s.playMode == 'clip' && !s.cPaused && s.cT > 1, 20000); await T.hide(); await T.until(s => s.clipSnd && !s.aPaused, 5000); await sleep(1200);
    const nx = nextHeard(HA, id), nn = nextHeard(HA, nx);
    await T.page.evaluate(() => window.__ms.nexttrack()); ck('Next: ' + nx, await T.until(s => s.cur == nx && s.clipSnd && !s.aPaused, 8000), st(await T.s())); await sleep(1200);
    await T.page.evaluate(() => window.__ms.nexttrack()); ck('Next: ' + nn, await T.until(s => s.cur == nn && s.clipSnd && !s.aPaused, 8000), st(await T.s())); await sleep(1200);
    await T.page.evaluate(() => window.__ms.previoustrack()); ck('Previous: ' + nx, await T.until(s => s.cur == nx && s.clipSnd && !s.aPaused, 8000), st(await T.s()));
    const s = await T.s(); ck('still playing, nothing waits', s.playing && !s.resting, st(s));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});

/* ============ what still waits, and what cannot be had ============ */
wants('a device that refuses a sound in the dark: one step to the first story with sound, then it waits; seen again, the video plays | iphone-strict', async ck => {
  const T = await open('iphone-strict', { hash: 'browse/instagram' });
  try {
    const first = await tap(T, '#bbody [data-list="igA"]'); await sleep(150); await T.page.evaluate(REC); const tD = Date.now(); await T.hide(); await sleep(9000);
    const s = await T.s(), o = order((await rows(T)).filter(x => x[0] >= tD)), nx = nextHeard(HA, first);
    ck('it waits', !s.playing && s.resting == 'dark', st(s)); ck('after one step, not a walk through the highlight', o.length <= 2 && s.cur == nx, o.join(' '));
    await T.show(); ck('seen again, it plays there as a video', await T.until(x => x.playing && x.cur == nx && !x.cPaused && x.cT > .3, 6000), st(await T.s()));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
wants('a clip that turns out to hold no sound (its index says it does): passed over for the next one, and not tried again | nothing-phone-1', async ck => {
  const i = HA.findIndex(canBeHeard), bad = HA[i].slice(0, 4), mute = fs.readFileSync(path.join(here, 'fx/clipmute.mp4'));
  const T = await open('nothing-phone-1', { hash: 'browse/instagram', routes: async ctx => { await ctx.route(new RegExp('/clips/v/' + bad + '\\.mp4'), r => r.fulfill({ status: 200, contentType: 'application/octet-stream', body: mute })) } });
  try {
    const first = await tap(T, '#bbody [data-list="igA"]'); await sleep(150); await T.page.evaluate(REC); const tD = Date.now(); await T.hide();
    const nx = nextHeard(HA, HA[i]); ck('the story after it is heard (' + nx + ')', await T.until(s => s.cur == nx && s.clipSnd && !s.aPaused, 20000), st(await T.s()));
    const X = (await rows(T)).filter(x => x[0] >= tD); ck('it never waited', !X.some(x => !x[4] || x[5]), order(X).join(' '));
    ck('the page no longer calls that clip heard, and still calls the others so', await T.page.evaluate(([a, b]) => !window.__t.heardId(a) && window.__t.heardId(b), [HA[i], nx]), '');
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
wants('a clip that cannot be fetched in the dark: it does not walk on unheard through the highlight | android', async ck => {
  const T = await open('android', { hash: 'browse/instagram', routes: async ctx => { await ctx.route(/\/clips\//, r => r.abort()) } });
  try {
    await tap(T, '#bbody [data-list="igA"]'); await sleep(150); await T.page.evaluate(REC); const tD = Date.now(); await T.hide(); await sleep(50000);
    const s = await T.s(), o = order((await rows(T)).filter(x => x[0] >= tD));
    ck('it waits in the end', !s.playing && s.resting == 'dark', st(s)); ck('having passed at most a few things', o.length <= 5, o.join(' '));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
for (const [what, opt] of [['the sound switched off', { sound: false }], ['the work censored', { raw: false }]]) wants(`the highlight with ${what}: in the dark it waits where it is, as before | android`, async ck => {
  const T = await open('android', Object.assign({ hash: 'browse/instagram' }, opt));
  try {
    const first = await tap(T, '#bbody [data-list="igA"]'); if (opt.raw === false) await T.play(); await T.until(s => s.playing && s.cur == first, 8000); await sleep(600); await T.hide(); await sleep(6000);
    let s = await T.s(); ck('waits in the dark where it is', !s.playing && s.resting == 'dark' && s.cur == first, st(s));
    await T.show(); await sleep(2000); s = await T.s(); ck('goes on from there when it is seen', s.playing && HA.slice(0, 2).includes(s.cur), st(s));
    ck('no sound was made of any clip', await made(T) == 0, `${await made(T)} made`);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});

/* ============ left to itself ============ */
wants('left to itself at a story with sound when the screen goes dark: the story is heard to its end, then the wander goes on to what can be heard | nothing-phone-1', async ck => {
  const T = await open('nothing-phone-1', { hash: 's002' });
  try {
    const id = HA.find(canBeHeard); await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay());
    await T.page.evaluate(id => window.__t.go(id, { play: 1, drift: 1 }), id); await T.until(s => s.cur == id && s.playMode == 'clip' && !s.cPaused && s.cT > 2, 20000); await T.page.evaluate(REC);
    const tD = Date.now(); await T.hide(); ck('its sound goes on', await T.until(s => s.clipSnd && !s.aPaused, 5000), st(await T.s()));
    ck('at its end the work goes somewhere else', await T.until(s => s.cur != id && s.playing && !s.aPaused, 30000), st(await T.s())); await sleep(1500);
    const X = (await rows(T)).filter(x => x[0] >= tD), o = order(X), mine = X.filter(x => x[1] == id), last = mine[mine.length - 1];
    ck('the story was heard to its end, not cut off', last && last[8] > 17, last ? `left at ${last[8].toFixed(1)} s of 20` : ''); /* the stand-in clip is twenty seconds long */
    ck('what it went to is not a clip, and can be heard', o.length >= 2 && !isClip(R[o[1].slice(0, 4)]) && canBeHeard(o[1]), o.join(' '));
    ck('it never waited', !X.some(x => !x[4] || x[5]), '');
    const rf = await T.refused(); ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused` : '');
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});

/* ============ every part of Browse, by its first tile, the screen dark at once ============ */
/* The author: "there might be more such errors hiding on the site". What must hold everywhere: if the list the tile belongs to
   holds anything that can be heard, play is heard on in that list and never waits; if it holds nothing (the Screenshots, the
   Camera roll, the pictures made in 2026), the work goes on by itself, to things that can be heard, and never waits either
   (Amendment 34; until 17 December 2026 it waited at the thing chosen). Nothing else is right. */
const PARTS = [['The document', 'browse/document', '#bbody [data-id]'], ['Calls', 'browse/calls', '#bbody [data-id]'], ['Camera roll', 'browse/camera', '#bbody [data-id]'], ['Phone videos', 'browse/videos', '#bbody [data-id]'],
  ['Instagram, the second highlight', 'browse/instagram', '#bbody [data-list="igB"]'], ['Instagram, day by day', 'browse/instagram', '#bbody [data-list="igt"]'], ['Screenshots', 'browse/screenshots', '#bbody [data-id]'],
  ['Made in 2026', 'browse/made-in-2026', '#bbody [data-id]'], ['Lines', 'browse/lines', '#bbody [data-id]'], ['Day by day', 'browse/days', '#bbody [data-id]'], ['Marks since 2026', 'browse/marks', '#bbody [data-id]'],
  ['a theme', 'themes', '#tlist [data-id]'], ['Find', 'find/happiness', '#views [data-list="fres"]']];
for (const [part, hash, sel] of PARTS) for (const ms of [30, 1500]) wants(`${part}: its first tile, the screen dark ${ms} ms later: heard on in its list if that holds anything to hear, handed over to the work left to itself if not | nothing-phone-1`, async ck => {
  const T = await open('nothing-phone-1', { hash });
  try {
    if (part == 'a theme') { await T.page.waitForSelector('#tsubj [data-t]', { timeout: 25000 }); await T.page.locator('#tsubj [data-t]').first().tap(); await sleep(800) }
    const id = await tap(T, sel), L = await listOf(T), kind = await T.page.evaluate(() => window.__t.ctx.kind); /* read before the dark: what the wander shows after a hand-over brings its own list */
    await sleep(ms); await T.page.evaluate(REC); const tD = Date.now(); await T.hide(); await sleep(16000);
    const s = await T.s(), X = (await rows(T)).filter(x => x[0] >= tD);
    const pg = L ? await T.page.evaluate(L => L.map(x => window.__t.heardId(/^r\d{3}$/.test(x) ? x + '.0000' : x)), L) : [], diff = L ? L.filter((x, i) => /^[mrs]\d/.test(x) && pg[i] != canBeHeard(x)) : [];
    if (L) ck('the page and this file call the same things of its list heard', diff.length == 0, diff.length ? `${diff.length} differ, first ${diff[0]}` : `${L.length} things, ${pg.filter(Boolean).length} can be heard`);
    const any = kind == 'rec' ? canBeHeard(id) : !!L && (pg.some(Boolean) || canBeHeard(id));
    if (any) {
      const on = X.filter(x => x[0] > tD + 4500);
      ck('its list holds something to hear: it never waited', !X.some(x => !x[4] || x[5]), (X.find(x => !x[4] || x[5]) || []).join(' '));
      ck('and it is heard', on.filter(x => x[2]).length / Math.max(1, on.length) > .7 && canBeHeard(s.cur), `${Math.round(100 * on.filter(x => x[2]).length / Math.max(1, on.length))} in 100 of the time after the first seconds; at ${s.cur}`);
      const rf = await T.refused(); ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused` : '');
      const inL = x => x == id || L.includes(x) || L.includes(x.slice(0, 4)) || (/^r\d{3}\.\d{4}$/.test(x) && (b => b == id || L.includes(b))(x.slice(0, 5) + pad(+x.slice(5) - 1, 4))); /* a minute of a list is heard to the end of its sentence, which can lie in the minute after it */
      const far = L && L.some(x => /^r\d{3}\.\d{4}$/.test(x) && +x.slice(5) >= 24); /* the stand-in for a call's full video is 25 minutes long: a minute beyond that, once the video has come, is shown as its last one (Find's first answer stands at minute 96), so there only "not left to itself" is asked */
      ck('it stayed in its list', !s.drift && (kind == 'rec' || !L || far || order(X).every(inL)), `left to itself ${s.drift}; ${order(X).join(' ')}`);
    } else {
      const on = X.filter(x => x[0] > tD + 5500), o = order(X), out = o.filter(x => x != id && !(L || []).includes(x));
      ck('its list holds nothing to hear: it never waited', !X.some(x => !x[4] || x[5]), (X.find(x => !x[4] || x[5]) || []).join(' '));
      ck('the work went on by itself, to things that can be heard and are not of that list', s.drift && out.length >= 1 && out.every(canBeHeard) && !isClip(R[s.cur.slice(0, 4)]), `left to itself ${s.drift}; ${o.join(' ')}`);
      ck('and it is heard', on.filter(x => x[2]).length / Math.max(1, on.length) > .7, `${Math.round(100 * on.filter(x => x[2]).length / Math.max(1, on.length))} in 100 of the time after the first seconds`);
      const rf = await T.refused(); ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused` : '');
    }
    await T.show(); await sleep(2500); const z = await T.s(); ck('seen again, it plays' + (any ? '' : ' on where the work took it'), z.playing && !z.resting && (any || z.drift), st(z));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});

/* ============ a list with nothing to hear (Amendment 34) ============ */
for (const prof of ['nothing-phone-1', 'android', 'android-first', 'android-15', 'android-sleepy', 'iphone', 'desktop']) wants(`Screenshots, its first picture, the screen off at once, 40 s: the work goes on by itself and is heard | ${prof}`, async ck => {
  const T = await open(prof, { hash: 'browse/screenshots' });
  try {
    const id = await tap(T, '#bbody [data-id]'); await sleep(150); const L = await listOf(T); await T.page.evaluate(REC); const tD = Date.now(); await T.hide();
    ck('the list is the screenshots, and none of them can be heard', !!L && L.length > 300 && L.includes(id) && !L.some(canBeHeard), L ? `${L.length} pictures` : 'no list');
    const t0 = Date.now(); while (Date.now() - t0 < 40000 && !T.asleep) await sleep(400);
    ck('the device never found the page silent long enough to put it to sleep', T.slept == 0, T.slept ? `asleep ${((Date.now() - tD) / 1000).toFixed(0)} s after the screen went dark` : '');
    if (T.asleep) { await T.show(); await sleep(400) }
    const X = (await rows(T)).filter(x => x[0] >= tD), o = order(X), out = o.filter(x => x != id), s = await T.s();
    ck('it never waited and never stopped', !X.some(x => !x[4] || x[5]), (X.find(x => !x[4] || x[5]) || []).join(' '));
    ck('it left the screenshots within three seconds, for things that can be heard, none of them a clip', out.length >= 1 && s.drift && out.every(x => canBeHeard(x) && !L.includes(x) && !isClip(R[x.slice(0, 4)])) && (X.find(x => x[1] != id) || [9e15])[0] - tD < 3000, `left to itself ${s.drift}; ${o.join(' ')}; left after ${(((X.find(x => x[1] != id) || [0])[0] - tD) / 1000).toFixed(1)} s`);
    const on = X.filter(x => x[0] > tD + 5000), frac = on.filter(x => x[2]).length / Math.max(1, on.length);
    ck('heard nearly all the time, with no silence longer than three seconds', frac > .8 && silence(X, tD + 5000) <= 3, `${Math.round(frac * 100)} in 100 of the time; longest silence ${silence(X, tD + 5000).toFixed(2)} s`);
    if (/^android-15|^nothing/.test(prof)) { const rf = await T.refused(); ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused` : '') }
    await T.show(); await sleep(2500); const z = await T.s(); ck('seen again, it plays on where the work took it', z.playing && !z.resting && z.drift && !L.includes(z.cur), st(z));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
for (const [part, hash] of [['Camera roll', 'browse/camera'], ['Made in 2026', 'browse/made-in-2026']]) wants(`${part}, a picture in the middle of it, play for four seconds, then the screen off: the work goes on by itself | nothing-phone-1`, async ck => {
  const T = await open('nothing-phone-1', { hash });
  try {
    await T.page.waitForSelector('#bbody [data-id]', { state: 'attached', timeout: 25000 }); await sleep(500); const n = await T.page.locator('#bbody [data-id]').count(), id = await tap(T, '#bbody [data-id]', Math.min(n - 1, 7)); await sleep(4000);
    const L = await listOf(T); await T.page.evaluate(REC); const tD = Date.now(); await T.hide(); await sleep(14000);
    const X = (await rows(T)).filter(x => x[0] >= tD), o = order(X), out = o.filter(x => !L.includes(x)), s = await T.s();
    ck('none of its ' + (L || []).length + ' pictures can be heard', !!L && L.length > 20 && !L.some(canBeHeard), '');
    ck('it never waited', !X.some(x => !x[4] || x[5]), ''); ck('the work went on by itself to what can be heard', s.drift && out.length >= 1 && out.every(canBeHeard), o.join(' '));
    ck('and it is heard', X.filter(x => x[0] > tD + 5000 && x[2]).length / Math.max(1, X.filter(x => x[0] > tD + 5000).length) > .7, '');
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
wants('Next on a lock screen after Screenshots has handed over: it moves on from where the work went, heard, and nothing waits | nothing-phone-1', async ck => {
  const T = await open('nothing-phone-1', { hash: 'browse/screenshots' });
  try {
    const id = await tap(T, '#bbody [data-id]'); await sleep(150); const L = await listOf(T); await T.hide(); /* the list is read before the dark: what the wander shows brings its own */
    ck('handed over and heard', await T.until(s => s.drift && s.playing && !L.includes(s.cur) && !s.aPaused, 12000), st(await T.s())); await sleep(2500);
    const b = await T.s(); await T.page.evaluate(REC); const tD = Date.now(); await T.page.evaluate(() => window.__ms.nexttrack());
    ck('within ten seconds something else is heard, not of the screenshots', await T.until(s => s.playing && s.cur != b.cur && !L.includes(s.cur) && !s.aPaused, 10000) && canBeHeard((await T.s()).cur), st(await T.s())); await sleep(1500);
    const X = (await rows(T)).filter(x => x[0] >= tD); ck('it never waited', !X.some(x => !x[4] || x[5]), order(X).join(' '));
    const rf = await T.refused(); ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused` : '');
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
wants('in sight Screenshots is as it was: picture after picture in its order, nothing handed over | android', async ck => {
  const T = await open('android', { hash: 'browse/screenshots' });
  try {
    const id = await tap(T, '#bbody [data-id]'); await T.page.evaluate(REC); const L = await listOf(T), i = L.indexOf(id);
    ck('the third picture comes in its turn', await T.until(s => s.cur == L[i + 2], 30000), st(await T.s())); const s = await T.s(), o = order(await rows(T));
    ck('in the list\'s order, and the work is not left to itself', o.join() == L.slice(i, i + 3).join() && !s.drift, `${o.join(' ')}; left to itself ${s.drift}`);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
for (const [what, opt] of [['the sound switched off', { sound: false }], ['the work censored', { raw: false }]]) wants(`Screenshots with ${what}: in the dark it waits at the picture, as before, and goes on from it when seen | android`, async ck => {
  const T = await open('android', Object.assign({ hash: 'browse/screenshots' }, opt));
  try {
    const id = await tap(T, '#bbody [data-id]'); if (opt.raw === false) await T.play(); await T.until(s => s.playing && s.cur == id, 8000); await sleep(600); await T.hide(); await sleep(7000); const L = await listOf(T);
    let s = await T.s(); ck('waits in the dark where it is, not handed over', !s.playing && s.resting == 'dark' && s.cur == id && !s.drift, st(s));
    await T.show(); await sleep(2000); s = await T.s(); ck('goes on from there when it is seen', s.playing && !s.drift && L.slice(L.indexOf(id), L.indexOf(id) + 2).includes(s.cur), st(s));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
wants('a device that refuses a sound in the dark: Screenshots hands over, the sound is refused, and it waits; seen again, it plays | iphone-strict', async ck => {
  const T = await open('iphone-strict', { hash: 'browse/screenshots' });
  try {
    await tap(T, '#bbody [data-id]'); await sleep(150); await T.page.evaluate(REC); const tD = Date.now(); await T.hide(); await sleep(12000);
    const s = await T.s(), o = order((await rows(T)).filter(x => x[0] >= tD));
    ck('it waits', !s.playing && s.resting == 'dark', st(s)); ck('after at most a few steps, not a walk through the work', o.length <= 5, o.join(' '));
    await T.show(); ck('seen again, it plays', await T.until(x => x.playing && !x.resting, 6000), st(await T.s()));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
wants('a soundless recording somebody chose (its minutes are not a list): it still waits in the dark, and goes on in itself when seen | android', async ck => {
  const mute = Object.values(R).find(r => r.kind != 'story' && !(r.aud || []).length && !veiled[r.id]); /* r258 on that day: a voice memo listed without its sound */
  const T = await open('android', { hash: mute.id + '.0000' });
  try {
    await T.play(); await T.until(s => s.playing, 8000); await sleep(1500); await T.page.evaluate(() => { window.__t.go(window.__t.s.cur, { keep: 1, play: 1 }) }); await sleep(1500); const kind = await T.page.evaluate(() => window.__t.ctx.kind), b = await T.s(); await T.hide(); await sleep(7000);
    let s = await T.s(); ck('the minutes of one recording (' + mute.id + ', ' + mute.kind + '), chosen', kind == 'rec' && !b.drift && b.playing, `list kind ${kind}, left to itself ${b.drift}`);
    ck('waits in the dark, not handed over', !s.playing && s.resting == 'dark' && !s.drift && s.cur.slice(0, 4) == mute.id, st(s));
    await T.show(); await sleep(2000); s = await T.s(); ck('goes on in the recording when it is seen', s.playing && s.cur.slice(0, 4) == mute.id, st(s));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
wants('the document\'s first heading tapped while the index of the sounds has not arrived, the screen off at once: it is not taken for a silent list | nothing-phone-1', async ck => {
  let held = [], open_ = false; const T = await open('nothing-phone-1', { hash: 'browse/document', routes: async ctx => { await ctx.route(/\/i\/sound\.json/, r => { if (open_) r.continue(); else held.push(r) }) } });
  try {
    const id = await tap(T, '#bbody [data-id]'); await sleep(150); await T.page.evaluate(REC); const tD = Date.now(); await T.hide(); await sleep(2500);
    const mid = await T.s(); open_ = true; for (const r of held) r.continue().catch(() => {}); await sleep(14000);
    const X = (await rows(T)).filter(x => x[0] >= tD), o = order(X), s = await T.s(), L = await listOf(T);
    ck('while the index was on its way nothing was decided', held.length >= 1 && !mid.drift, `${held.length} request held; left to itself ${mid.drift}; ${st(mid)}`);
    ck('once it came, the list went on in itself to what can be heard', !s.drift && s.playing && !s.resting && L.some(canBeHeard) && o.every(x => L.includes(x)) && canBeHeard(s.cur), `left to itself ${s.drift}; ${o.join(' ')}`);
    ck('and it is heard', X.filter(x => x[0] > tD + 8000 && x[2]).length / Math.max(1, X.filter(x => x[0] > tD + 8000).length) > .6, '');
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});

/* ============ the sound that is made of a clip ============ */
const wavOf = T => T.page.evaluate(async () => { const a = window.__audios[0], b = window.__wav[a.src]; if (!b) return null; const buf = await b.arrayBuffer(), v = new DataView(buf), P = new Int16Array(buf, 44); let q = 0, pk = 0; for (let i = 0; i < P.length; i += 7) { q += P[i] * P[i]; pk = Math.max(pk, Math.abs(P[i])) }
  return { riff: String.fromCharCode(...new Uint8Array(buf, 0, 4)) + String.fromCharCode(...new Uint8Array(buf, 8, 4)), ch: v.getUint16(22, true), rate: v.getUint32(24, true), bits: v.getUint16(34, true), bytes: buf.byteLength, data: v.getUint32(40, true), sec: P.length / v.getUint16(22, true) / v.getUint32(24, true), rms: Math.sqrt(q / Math.ceil(P.length / 7)) / 32768, peak: pk / 32768, dur: a.duration } });
async function hear(T, id) { await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay()); await T.hide(); await T.page.evaluate(id => { window.__t.ctx = { kind: 'list', list: [id] }; return window.__t.go(id, { keep: 1, play: 1 }) }, id); return T.until(s => s.cur == id && s.clipSnd && !s.aPaused && s.aT > .5, 30000) }
wants('the sound made of a clip is a WAV of what the clip holds: its length, its level, nothing added | nothing-phone-1', async ck => {
  const T = await open('nothing-phone-1', { hash: 's002' });
  try {
    const id = HA.find(canBeHeard); ck('heard from its sound', await hear(T, id), st(await T.s())); const w = await wavOf(T);
    ck('a 16-bit WAV at 44.1 kHz whose header says what it holds', !!w && w.riff == 'RIFFWAVE' && w.bits == 16 && w.rate == 44100 && w.data == w.bytes - 44 && w.ch >= 1 && w.ch <= 2, JSON.stringify(w));
    if (!REAL) ck('as long as the stand-in clip (20 s), and a steady tone as in it (an eighth of full level)', !!w && Math.abs(w.sec - 20) < .2 && Math.abs(w.dur - 20) < .2 && w.rms > .06 && w.rms < .12 && w.peak < .3, JSON.stringify(w));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
if (REAL) for (const f of fs.readdirSync(REAL).filter(f => /^r\d{3}\.mp4$/.test(f)).sort()) { const rid = f.slice(0, 4), r = R[rid]; if (!r || !canBeHeard(rid)) continue;
  wants(`the real clip ${rid} (${r.sec} s): its sound is decoded and heard in the dark | nothing-phone-1`, async ck => {
    const T = await open('nothing-phone-1', { hash: 's002' });
    try {
      const t0 = Date.now(); ck('heard from its sound', await hear(T, rid + '.0000'), st(await T.s())); const w = await wavOf(T), far = r.sec > 60;
      ck(far ? 'longer than a minute: one channel at 22.05 kHz' : 'up to a minute: 44.1 kHz, at most two channels', !!w && w.riff == 'RIFFWAVE' && w.bits == 16 && w.rate == (far ? 22050 : 44100) && (far ? w.ch == 1 : w.ch <= 2), JSON.stringify(w));
      ck('as long as the clip, at most eleven megabytes, and not silent', !!w && Math.abs(w.sec - r.sec) < 1.2 && w.bytes < 11e6 && w.rms > .002, w ? `${w.sec.toFixed(1)} s, ${(w.bytes / 1e6).toFixed(1)} MB, level ${w.rms.toFixed(3)} (peak ${w.peak.toFixed(2)}); ${((Date.now() - t0) / 1000).toFixed(1)} s from the step to the sound` : '');
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    } finally { await T.close() }
  }) }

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
fs.writeFileSync(path.join(here, 'results-clips.json'), JSON.stringify(results, null, 1));
console.log(`\n${jobs.length - failed} of ${jobs.length} scenarios pass, ${passed} of ${checks} checks`);
process.exit(failed ? 1 : 0);
