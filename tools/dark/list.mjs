// A list somebody chose, listened to with the screen off (Amendment 31, 14 December 2026): the rule, and the page keeping it.
//   node tools/dark/list.mjs <archiveDir> [part of a name]     (the server of this folder must be running: see server.mjs)
// What the author did on his phone, with a speaker: he chose a heading of the document, its first picture, and switched the screen
// off. Play stopped at the first picture that has no moment of sound (m00010 under "CyberBullying", m00254 under "#BlankWall"),
// and under "#HappinessIS" thirteen silent pictures come before the first one that says anything. Until that day a thing somebody
// chose waited in the dark at whatever is silent (Amendments 20 and 26). Now, out of sight, a list goes on to its next thing that
// can be heard; in sight it shows every thing as before; and where nothing can be heard (the sound off, censored) it waits as
// before. A list of photographs, which holds nothing to hear, waited too until 17 December 2026 and hands over to the work left
// to itself since (Amendment 34). Since 16 December 2026 a phone video or story that holds sound is one of the things that can
// be heard there (Amendment 33; its own rehearsal is clips.mjs).
// The rule is stated here a second time in this file's own words (canBeHeard, nextHeard) and held against the page's; then the
// page is played on stand-in devices. Every piece of sound is a tone: what is checked is which things sound, never what is heard.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open, done, sleep } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), site = path.resolve(here, '../..');
const arch = process.argv[2], FILTER = process.argv[3] || '', CONC = Number(process.env.CONC || 2);
if (!arch) { console.error('usage: node tools/dark/list.mjs <archiveDir> [filter]'); process.exit(2) }
const J = f => JSON.parse(fs.readFileSync(f, 'utf8')), pad = (n, w) => String(n).padStart(w, '0'), mid = n => 'm' + pad(n, 5);
const R = Object.fromEntries(J(path.join(arch, 'r/index.json')).recordings.map(r => [r.id, r]));
const snd = J(path.join(arch, 'i/sound.json')), doc = J(path.join(arch, 'i/doc.json')), veiled = J(path.join(site, 'data/veiled.json')).ids || {};
const IMGS = J(path.join(site, 'data/archive.json')).images, DOCN = Math.max(...Object.keys(doc.pics).map(Number)), DOC = IMGS.filter(n => n <= DOCN);
const seeds = (() => { const o = {}; for (const s of J(path.join(site, 'data/seeds-2021.json'))) if (s.shot) o[+s.shot] = s.id; return o })(); /* a picture that carries a line of 2021 plays the line's own moment */

/* ---- the rule, said again ---- */
const hasAud = (r, sec) => !!r && (r.aud || []).includes(Math.floor(sec / 3600));
const shown = (rid, sec) => !veiled[rid] && !veiled[rid + '.' + pad(Math.floor(sec / 60), 4)];
const moment = e => !!e && hasAud(R[e[0]], Math.max(0, e[1] - .6)) && shown(e[0], e[1]);
function canBeHeard(id) { /* out of sight: a picture or a line with its moment of sound, a minute whose sound lies in the pieces; and since 16 December 2026 (Amendment 33, clips.mjs) a phone video or story whose clip holds sound, heard from that sound */
  let m; if (veiled[id]) return false;
  if ((m = /^m(\d{5})$/.exec(id))) { const sd = seeds[+m[1]]; return moment(sd && snd.lines[sd] || snd.at[+m[1]]) }
  if ((m = /^(r\d{3})(?:\.(\d{4}))?$/.exec(id))) { const r = R[m[1]]; return !!r && !veiled[m[1]] && !veiled[m[1] + '.' + (m[2] || '0000')] && (r.kind == 'story' && r.clip ? !!r.at && r.audio !== false : hasAud(r, +(m[2] || 0) * 60)) }
  if (/^s\d+/.test(id)) return moment(snd.lines[id]);
  return false;
}
function nextHeard(L, id, d = 1) { const i = L.indexOf(id), n = L.length; for (let k = 1; k < n; k++) { const x = L[(((i + d * k) % n) + n) % n]; if (canBeHeard(x)) return x } return '' }

/* five pictures in a row of the document: heard, silent, heard, silent, heard. Found in the data, not named: on 14 December 2026 the
   clock on the pictures gave a moment of sound to m00254 and m00256, which this file had used as its silent ones */
const Q = (() => { for (let i = 0; i + 4 < DOC.length; i++) { const q = DOC.slice(i, i + 5).map(mid); if (q.every((x, k) => canBeHeard(x) == (k % 2 == 0))) return q } return null })();
if (!Q) { console.error('no run of heard, silent, heard, silent, heard in the document'); process.exit(2) }
const clockJ = (() => { try { return J(path.join(arch, 'i/clock.json')) } catch (e) { return null } })();
const jobs = [], results = [];
const wants = (name, fn) => { if (!FILTER || name.includes(FILTER)) jobs.push([name, fn]) };
const late = ms => async ctx => { await ctx.route(/\/aud\//, async r => { await sleep(ms); await r.continue() }) };
const REC = () => { const a = window.__audios[0]; window.__r = []; setInterval(() => { const s = window.__t.s; window.__r.push([Date.now(), s.cur, !a.paused && !a.ended, document.hidden, s.playing, s.resting]) }, 50) };
const rows = T => T.page.evaluate(() => window.__r);
const order = L => { const o = []; for (const x of L) if (o[o.length - 1] != x[1]) o.push(x[1]); return o };
function silence(L, from) { let worst = 0, since = 0; for (const x of L) { if (x[0] < from) continue; if (x[2]) since = 0; else { if (!since) since = x[0]; worst = Math.max(worst, x[0] - since) } } return worst / 1000 }
const pics = (T, id, o) => T.page.evaluate(([id, o]) => { window.__t.ctx = { kind: 'pics' }; return window.__t.go(id, Object.assign({ keep: 1, play: 1 }, o || {})) }, [id, o]);
/* what he did: Browse, the document, a heading, the picture under it */
async function choose(T, id) {
  await T.page.waitForSelector('#dtocl button', { state: 'attached', timeout: 20000 });
  await T.page.evaluate(id => { if (!document.querySelector('#bbody [data-id="' + id + '"]')) { const n = +id.slice(1), B = [...document.querySelectorAll('#dtocl [data-toc]')].filter(b => +b.dataset.toc <= n).pop(); if (B) B.click() } }, id);
  await sleep(500);
  /* a long section shows its first pictures and the rest on demand: a picture that is not on the page yet is chosen as its tile would choose it (the document as the list) */
  if (await T.page.evaluate(id => { const b = document.querySelector('#bbody [data-id="' + id + '"]'); if (b) b.click(); return !b }, id)) await pics(T, id);
  return T.until(s => s.playing && s.cur == id, 10000);
}

/* ============ the rule against the page's, on the whole document ============ */
wants('the rule on every picture of the document, and from the first picture under every heading: the page and this file agree', async ck => {
  const T = await open('desktop', { hash: 'browse/document' });
  try {
    await T.page.waitForSelector('#dtocl button', { state: 'attached', timeout: 20000 }); await T.page.evaluate(() => window.__t.needSound());
    const got = await T.page.evaluate(L => L.map(n => window.__t.heardId('m' + String(n).padStart(5, '0'))), DOC);
    const bad = DOC.filter((n, i) => got[i] != canBeHeard(mid(n))), heard = DOC.filter(n => canBeHeard(mid(n))).length;
    let run = 0, longest = 0, runs = 0; for (const n of DOC) { if (canBeHeard(mid(n))) run = 0; else { if (!run) runs++; run++; longest = Math.max(longest, run) } }
    ck(`${DOC.length} pictures of the document: the page calls the same ones heard`, DOC.length > 5000 && bad.length == 0, bad.length ? `${bad.length} differ, first ${mid(bad[0])}` : `${heard} can be heard, ${DOC.length - heard} cannot, in ${runs} runs, the longest ${longest} pictures`);
    const heads = await T.page.evaluate(() => [...document.querySelectorAll('#dtocl [data-toc]')].map(b => [+b.dataset.toc, b.querySelector('span').textContent]));
    const list = await T.page.evaluate(() => [...new Set(window.__t.picIds())]), L = list.map(mid);
    const pg = await T.page.evaluate(async H => { window.__t.ctx = { kind: 'pics' }; /* the document as the list, whatever the visit happened to open on */ const o = []; for (const [n] of H) { const id = 'm' + String(n).padStart(5, '0'); o.push(window.__t.nextFrom(id, true, 1), window.__t.nextFrom(id, true, -1), window.__t.nextFrom(id, false, 1)) } return o }, heads);
    let wrong = 0, first = '', silentStart = 0; heads.forEach(([n, name], k) => { const id = mid(n); if (!canBeHeard(id)) silentStart++;
      const want = [nextHeard(L, id, 1), nextHeard(L, id, -1), L[(L.indexOf(id) + 1) % L.length]], have = pg.slice(k * 3, k * 3 + 3);
      if (want.join() != have.join()) { wrong++; if (!first) first = `${name} (${id}): page ${have.join(' ')} file ${want.join(' ')}` } });
    ck(`${heads.length} headings: from the first picture of each, the page goes on to the thing this file names, forward and back`, heads.length > 200 && wrong == 0, wrong ? `${wrong} differ; first: ${first}` : `${silentStart} headings begin with a picture that cannot be heard`);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});

/* ============ the page, played ============ */
const DEVICES = ['desktop', 'android', 'iphone', 'android-sleepy', 'android-15', 'nothing-phone-1'];
/* his three trials */
for (const prof of DEVICES) for (const [name, first, secs] of [['CyberBullying', 'm00008', 62], ['#BlankWall', 'm00251', 58], ['#HappinessIS', 'm01895', 34]]) {
  if (name != 'CyberBullying' && !/^(android|iphone|nothing-phone-1)$/.test(prof)) continue;
  wants(`a heading of the document chosen (${name}, ${first}), the screen off for ${secs} s: it plays on through the document | ${prof}`, async ck => {
    const T = await open(prof, { hash: 'browse/document', routes: late(400) });
    try {
      ck('chosen in Browse, it plays', await choose(T, first), JSON.stringify(await T.s()).slice(0, 200)); await T.page.evaluate(REC); await sleep(1500);
      const L = (await T.page.evaluate(() => [...new Set(window.__t.picIds())])).map(mid);
      const tD = Date.now(); await T.hide(); const t0 = Date.now(); while (Date.now() - t0 < secs * 1000 && !T.asleep) await sleep(400);
      ck('the device never found the page silent long enough to put it to sleep', T.slept == 0, T.slept ? `asleep ${((Date.now() - tD) / 1000).toFixed(0)} s after the screen went dark` : '');
      if (T.asleep) { await T.show(); await sleep(400) }
      const X = (await rows(T)).filter(x => x[0] >= tD), seen = order(X), went = seen.filter(x => x != first);
      const want = []; { let x = canBeHeard(first) ? first : nextHeard(L, first); if (x == first) x = nextHeard(L, x); for (let k = 0; k < went.length; k++) { want.push(x); x = nextHeard(L, x) } }
      ck('it never waited and never stopped', !X.some(x => !x[4] || x[5]), (X.find(x => !x[4] || x[5]) || []).join(' '));
      ck('it went on, thing after thing, to what can be heard and to nothing else, in the list\'s order', went.length >= 2 && went.join() == want.join(), `went ${seen.join(' ')}; the rule says ${want.join(' ')}`);
      ck('past the end of the heading it was chosen under', went.some(x => (doc.pics[+x.slice(1)] || [])[0] != (doc.pics[+first.slice(1)] || [])[0]) || name != 'CyberBullying', '');
      const from = tD + (canBeHeard(first) ? 0 : 3000), on = X.filter(x => x[0] > from), frac = on.filter(x => x[2]).length / Math.max(1, on.length), sil = silence(X, from);
      ck('heard nearly all the time, with no silence longer than two and a half seconds', frac > .8 && sil <= 2.5, `${Math.round(frac * 100)} in 100 of the time; longest silence ${sil.toFixed(2)} s`);
      if (/^android-15|^nothing/.test(prof)) { const rf = await T.refused(); ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused` : '') }
      await T.show(); await sleep(2500); const s = await T.s(); ck('seen again, it is playing where it has got to', s.playing && want.includes(s.cur), `playing ${s.playing} cur ${s.cur}`);
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    } finally { await T.close() }
  });
}
/* in sight nothing has changed: every picture of the list is shown, the silent ones too */
wants(`in sight the same list shows every picture, the silent one too (${Q[0]}, ${Q[1]}, ${Q[2]}) | android`, async ck => {
  const T = await open('android', { hash: 'browse/document' });
  try {
    await choose(T, Q[0]); await T.page.evaluate(REC);
    ck(Q[1] + ', which says nothing, is shown', await T.until(s => s.cur == Q[1] && s.playing, 60000), (await T.s()).cur);
    ck('and ' + Q[2] + ' after it', await T.until(s => s.cur == Q[2] && s.playing, 30000), (await T.s()).cur);
    const o = order(await rows(T)); ck('in that order, nothing passed over', o.join() == Q.slice(0, 3).join(), o.join(' '));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
/* where nothing can be heard, what is silent waits as before (Amendment 20) */
for (const [what, opt] of [['the sound switched off', { sound: false }], ['the work censored', { raw: false }]]) wants(`a list chosen with ${what}: in the dark it waits where it is, as before | android`, async ck => {
  const T = await open('android', Object.assign({ hash: 's002' }, opt));
  try {
    await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay()); await pics(T, 'm00253'); await sleep(1500); await T.hide(); await sleep(5000);
    let s = await T.s(); ck('waits in the dark where it is', !s.playing && s.resting == 'dark' && s.cur == 'm00253', `playing ${s.playing} rest '${s.resting}' cur ${s.cur}`);
    await T.show(); await sleep(2000); s = await T.s(); ck('goes on from there when it is seen', s.playing && /^m0025[34]$/.test(s.cur), `playing ${s.playing} cur ${s.cur}`);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
/* until 17 December 2026 such a list waited at the thing chosen; by the author's word it hands over to the work left to itself (Amendment 34; clips.mjs has every part of Browse) */
wants('a list that holds nothing with sound (three photographs): in the dark it hands over to the work left to itself | android', async ck => {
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
/* a list of mixed things: a photograph, a phone video with sound and one without, a screenshot with sound, a silent one, a voice memo.
   Until 16 December 2026 both phone videos were passed over; since then the one that holds sound is heard from it (Amendment 33) */
for (const prof of ['android', 'nothing-phone-1']) wants(`a list of mixed things in the dark: only what can be heard, in the list's order | ${prof}`, async ck => {
  const T = await open(prof, { hash: 's002', routes: late(300) });
  try {
    const LIST = ['m00251', 'm06003', 'r108.0000', Q[1], 'm00255', 'r009.0000', 'r065.0003', 'm06004', 'm00257'];
    await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay()); await T.page.evaluate(REC);
    await T.page.evaluate(L => { window.__t.ctx = { kind: 'list', list: L }; return window.__t.go(L[0], { keep: 1, play: 1 }) }, LIST); await T.until(s => s.shotLive, 8000); await sleep(800);
    const tD = Date.now(); await T.hide(); ck('it comes to the voice memo', await T.until(s => s.cur == 'r065.0003' && s.audioLive, 90000), (await T.s()).cur); await sleep(3000);
    const X = (await rows(T)).filter(x => x[0] >= tD), o = order(X);
    ck('m00251, the phone video with sound, m00255, the voice memo: the photograph, the phone video without sound and the silent picture are passed over', o.join() == 'm00251,r108.0000,m00255,r065.0003', o.join(' '));
    ck('it never waited', !X.some(x => !x[4] || x[5]), ''); ck('the page and this file call the same things of it heard', LIST.filter(canBeHeard).join() == 'm00251,r108.0000,m00255,r065.0003,m00257', LIST.filter(canBeHeard).join(' '));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
/* Next and Previous pressed on a lock screen, while it is listened to */
for (const prof of ['android', 'nothing-phone-1']) wants(`Next and Previous on a lock screen in the dark go to what can be heard, forward and back | ${prof}`, async ck => {
  const T = await open(prof, { hash: 'browse/document', routes: late(300) });
  try {
    await choose(T, Q[2]); await T.until(s => s.shotLive, 8000); await sleep(800); await T.hide(); await sleep(1200);
    await T.page.evaluate(() => window.__ms.previoustrack()); ck(`Previous: ${Q[0]} (${Q[1]} says nothing)`, await T.until(s => s.cur == Q[0] && s.shotLive, 8000), (await T.s()).cur); await sleep(1200);
    await T.page.evaluate(() => window.__ms.nexttrack()); ck('Next: ' + Q[2], await T.until(s => s.cur == Q[2] && s.shotLive, 8000), (await T.s()).cur); await sleep(1200);
    await T.page.evaluate(() => window.__ms.nexttrack()); ck(`Next: ${Q[4]} (${Q[3]} says nothing)`, await T.until(s => s.cur == Q[4] && s.shotLive, 8000), (await T.s()).cur);
    const s = await T.s(); ck('still playing, nothing waits', s.playing && !s.resting, `playing ${s.playing} rest '${s.resting}'`);
    await T.show(); await sleep(600); await T.page.evaluate(() => window.__ms.previoustrack()); await sleep(900);
    ck(`in sight Previous goes to the picture before, silent or not (${Q[3]})`, (await T.s()).cur == Q[3], (await T.s()).cur);
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
/* a device that lets no sound begin in the dark is not argued with: it waits, and it does not go round the list */
wants('a device that refuses a sound in the dark: from a silent picture it tries the next heard one, then waits; seen again, it plays | iphone-strict', async ck => {
  const T = await open('iphone-strict', { hash: 'browse/document' });
  try {
    await choose(T, Q[1]); await T.page.evaluate(REC); await sleep(1200); const tD = Date.now(); await T.hide(); await sleep(9000);
    const s = await T.s(), o = order((await rows(T)).filter(x => x[0] >= tD));
    ck('it waits', !s.playing && s.resting == 'dark', `playing ${s.playing} rest '${s.resting}' cur ${s.cur}`); ck('after one step, not a walk through the list', o.length <= 2 && s.cur == Q[2], o.join(' '));
    await T.show(); ck('seen again, it plays there', await T.until(x => x.playing && x.shotLive && x.cur == Q[2], 6000), JSON.stringify(await T.s()).slice(0, 160));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});
wants('the sound cannot be fetched in the dark: it does not walk on unheard through the list | android', async ck => {
  const T = await open('android', { hash: 'browse/document', routes: async ctx => { await ctx.route(/\/aud\//, r => r.abort()) } });
  try {
    await choose(T, Q[1]); await T.page.evaluate(REC); await sleep(1200); const tD = Date.now(); await T.hide(); await sleep(45000);
    const s = await T.s(), o = order((await rows(T)).filter(x => x[0] >= tD));
    ck('it waits in the end', !s.playing && s.resting == 'dark', `playing ${s.playing} rest '${s.resting}' cur ${s.cur}`); ck('having passed at most a few things', o.length <= 5, o.join(' '));
    ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
  } finally { await T.close() }
});

/* ============ pictures placed by the clock that stands on them (14 December 2026; Amendment 32) ============ */
if (clockJ) {
  const begin = rid => (Date.parse(R[rid].start) - Date.UTC(2021, 10, 1)) / 1000 + 3600 + (clockJ.start[rid] || 0);   // on the desktop's clock, seconds since 1 November
  const minuteOf = t => ((Math.floor(t / 60) % 1440) + 1440) % 1440, apart = (a, b) => Math.abs(((a - b + 720) % 1440 + 1440) % 1440 - 720);
  wants('the sound index: what the clock placed lies in the minute the clock shows, and nowhere a start is not settled', async ck => {
    let one = 0, two = 0, bad1 = [], bad2 = [], odd = [];
    for (const [n, e] of Object.entries(snd.at)) {
      const c = clockJ.at[n];
      if (e.length > 4) {
        if (c == null) { bad2.push(n); continue }
        const d = Math.min(apart(c, minuteOf(begin(e[0]) + e[1])), apart(c, minuteOf(begin(e[0]) + e[2])));
        if (e[4] == 2) { two++; if (!(e[0] in clockJ.start) || e[3] !== null || d > 0 || e[2] - e[1] > 20.1 || e[2] - e[1] < 1.5) bad2.push(n) }
        else if (e[4] == 1) { one++; if (!Array.isArray(e[3]) || d > 1) bad1.push(n) }
        else bad2.push(n);
      } else if (c != null && e[0] in clockJ.start && Math.min(apart(c, minuteOf(begin(e[0]) + e[1])), apart(c, minuteOf(begin(e[0]) + e[2]))) > 1) odd.push(n);
    }
    ck('placed by the clock alone: a stretch of at most twenty seconds inside the minute on the clock, in a recording whose start is settled, with no word moments', two > 100 && bad2.length == 0, `${two} pictures` + (bad2.length ? `; wrong: ${bad2.slice(0, 8).join(' ')}` : ''));
    ck('words found with the clock\'s help: within a minute of the clock, with their word moments', one > 50 && bad1.length == 0, `${one} pictures` + (bad1.length ? `; wrong: ${bad1.slice(0, 8).join(' ')}` : ''));
    ck('no picture placed by its words alone contradicts its clock any more', odd.length == 0, odd.slice(0, 8).join(' '));
    ck('nothing placed in a hidden recording or minute', !Object.entries(snd.at).some(([n, e]) => e.length > 4 && !shown(e[0], e[1])), '');
  });
  const two = Object.keys(snd.at).map(Number).sort((a, b) => a - b).find(n => snd.at[n][4] == 2 && !seeds[n] && canBeHeard(mid(n)));
  const one = Object.keys(snd.at).map(Number).sort((a, b) => a - b).find(n => snd.at[n][4] == 1 && !seeds[n] && canBeHeard(mid(n)) && snd.at[n][2] - snd.at[n][1] > 6);
  if (two) wants(`a picture placed by its clock alone (${mid(two)}) plays its minute, shows its words at once and says so | android`, async ck => {
    const T = await open('android', { hash: 's002', routes: late(300) }), e = snd.at[two];
    try {
      await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay()); await pics(T, mid(two));
      ck('it sounds', await T.until(s => s.shotLive && s.aT > 0, 9000), JSON.stringify(await T.s()).slice(0, 160)); await sleep(700);
      const s = await T.s(), at = Number((s.audKey || '').split('/')[1]) * 600 + s.aT;
      ck('from the recording and the stretch the index names (the sentence around it may begin up to six seconds before)', (s.audKey || '').startsWith(e[0] + '/') && at >= e[1] - 7.5 && at <= e[2] + 13, `${s.audKey} at ${at.toFixed(1)}; the index says ${e[0]} ${e[1]} to ${e[2]}`);
      const w = await T.page.evaluate(() => ({ all: document.querySelectorAll('#line .w').length, on: document.querySelectorAll('#line .w.on').length, who: document.querySelector('#who').textContent }));
      ck('its words stand at once: none waits to be lit in step', w.all > 0 && w.on == w.all, `${w.on} of ${w.all} lit`);
      ck('the line above them says that the sound is the minute on its clock', /sound of the minute on its clock/.test(w.who), w.who);
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    } finally { await T.close() }
  });
  if (one) wants(`a picture whose words the clock helped to find (${mid(one)}) plays like any other: its words come as they are said | android`, async ck => {
    const T = await open('android', { hash: 's002', routes: late(300) });
    try {
      await T.play(); await sleep(300); await T.page.evaluate(() => window.__t.stopPlay()); await pics(T, mid(one));
      ck('it sounds', await T.until(s => s.shotLive && s.aT > 0, 9000), JSON.stringify(await T.s()).slice(0, 160)); await sleep(400);
      const w = await T.page.evaluate(() => ({ all: document.querySelectorAll('#line .w').length, on: document.querySelectorAll('#line .w.on').length, who: document.querySelector('#who').textContent }));
      ck('some of its words still wait', w.all > 0 && w.on < w.all, `${w.on} of ${w.all} lit`);
      ck('and the line above them says nothing about a clock', !/clock/.test(w.who), w.who);
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    } finally { await T.close() }
  });
}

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
fs.writeFileSync(path.join(here, 'results-list.json'), JSON.stringify(results, null, 1));
console.log(`\n${jobs.length - failed} of ${jobs.length} scenarios pass, ${passed} of ${checks} checks`);
process.exit(failed ? 1 : 0);
