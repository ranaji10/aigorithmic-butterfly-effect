// The soundless sound under the work on a phone, and the notebook (Amendment 27, 11 December 2026).
//   node tools/dark/keep.mjs [part of a name]     (the server of this folder must be running: see server.mjs)
// The author's phone (a Nothing Phone 1, Android 15, Chrome 152) stopped play in the dark where one sound had ended and the
// next had not yet begun, at the landing and in the document. What is checked here:
//   1. on a browser that says it is Android, a second sound with nothing in it runs for as long as play is on and can be
//      heard, and only then; it follows a press on pause, the sound switch and the choice to see the work censored;
//   2. a stop of it that the page did not ask for is the device taking the sound away, and is treated as one;
//   3. on the stand-in for his phone (PROFILES 'android-15' in lib.mjs: no sound is given to a hidden page once nothing of it
//      plays) play pressed at the landing and left in the dark is never refused a sound and never stops;
//   4. the notebook is off unless somebody starts it at #log, writes what the sound does, stays in the browser, and is forgotten
//      with one press.
// None of this is a real phone. Whether the real one keeps a page that plays silence is what the notebook is for.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open, done, sleep } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), FILTER = process.argv[2] || '', CONC = Number(process.env.CONC || 2);
const jobs = [], results = [];
const wants = (name, fn) => { if (!FILTER || name.includes(FILTER)) jobs.push([name, fn]) };
const one = (name, prof, opts, fn) => wants(`${name} | ${prof}`, async ck => { const T = await open(prof, opts); try { await fn(T, ck); ck('no error on the page', T.errors.length == 0, T.errors.join(' | ').slice(0, 300)) } finally { await T.close() } });
/* the second sound, as the page holds it: null if it was never made */
const keep = T => T.page.evaluate(() => { const a = window.__audios[1]; return a ? { paused: a.paused, loop: a.loop, muted: a.muted, volume: a.volume, dur: a.duration, n: window.__audios.length } : null });
const stored = T => T.page.evaluate(() => ({ on: localStorage.getItem('abe-log'), v: JSON.parse(localStorage.getItem('abe-logv') || 'null') }));
const HEARD = 'm00560'; /* a screenshot of the document with its moment of sound */

/* ---- 1. when it runs ---- */
one('a sound with nothing in it runs while play is on and can be heard, and only then', 'android', { hash: HEARD }, async (T, ck) => {
  ck('before play is pressed there is no second sound', (await keep(T)) == null, '');
  await T.play(); await T.until(s => s.shotLive, 8000); await sleep(400);
  let k = await keep(T);
  ck('with play on it runs, repeating, at its full level', !!k && !k.paused && k.loop && !k.muted && k.volume == 1, JSON.stringify(k));
  ck('it is a minute long, so a phone counts it as something that plays', !!k && Math.abs(k.dur - 60) < .1, k ? `${k.dur} s` : '');
  const silent = await T.page.evaluate(() => { const b = window.__t.keepWav(); let n = 0; for (let i = 44; i < b.length; i++) if (b[i] != 128) n++; return [b.length, n] });
  ck('there is nothing in it: every sample is silence, and no file was fetched for it', silent[0] == 480044 && silent[1] == 0 && await T.page.evaluate(() => /^blob:/.test(window.__audios[1].src)), `${silent[0]} bytes, ${silent[1]} that are not silence`);
  await T.page.locator('#bplay').tap(); await sleep(300); k = await keep(T); let s = await T.s();
  ck('a press on pause stops it with the work', !s.playing && k.paused && s.aPaused, `playing ${s.playing} keep paused ${k.paused}`);
  await T.page.locator('#bplay').tap(); await T.until(s => s.shotLive, 8000); await sleep(300); k = await keep(T);
  ck('and play starts it again', !k.paused, '');
  await T.page.locator('#bsound').tap(); await sleep(400); k = await keep(T); s = await T.s();
  ck('with the sound switched off it stops, and play goes on silently', k.paused && s.playing && !s.soundOn, `keep paused ${k.paused} playing ${s.playing}`);
  await T.page.locator('#bsound').tap(); await sleep(600); k = await keep(T);
  ck('and comes back with the sound', !k.paused, '');
  await T.page.evaluate(() => window.__t.setRaw(false)); await sleep(300); k = await keep(T); s = await T.s();
  ck('censored, nothing sounds: it stops', k.paused && !s.playing, `keep paused ${k.paused} playing ${s.playing}`);
  ck('there are never more than the two sounds', k.n == 2, `${k.n}`);
});
one('censored from the beginning, it is never made', 'android', { hash: 'm06003', raw: false }, async (T, ck) => {
  await T.play(); await sleep(1200); ck('no second sound', (await keep(T)) == null, '');
});
for (const prof of ['desktop', 'iphone']) one('not on a browser that does not say Android', prof, { hash: HEARD }, async (T, ck) => {
  await T.play(); await T.until(s => s.shotLive, 8000); await sleep(600);
  ck('no second sound', (await keep(T)) == null, ''); ck('and the work plays', (await T.s()).playing, '');
});

/* ---- 2. a stop of it that the page did not ask for ---- */
/* `gap`: the work's own sound is silent for a moment, as between two things (stopped as the page stops it, so the page is not told) */
const stopKeep = (T, gap) => T.page.evaluate(gap => { if (gap) { window.__t.quiet(); window.__t.audio.pause() } window.__audios[1].pause() }, gap);
one('in the dark, with nothing of the work sounding, the device stops the soundless sound: the work waits, and goes on when seen', 'android', { hash: HEARD }, async (T, ck) => {
  await T.play(); await T.until(s => s.shotLive, 8000); await sleep(500); await T.hide(); await sleep(400);
  await stopKeep(T, true); await sleep(700);
  let s = await T.s(), k = await keep(T);
  ck('it waits where it is, as for any sound the device takes away in the dark', !s.playing && s.resting == 'dark' && s.aPaused && k.paused, `playing ${s.playing} rest '${s.resting}' keep paused ${k.paused}`);
  await sleep(3000); s = await T.s(); ck('and does not argue with the device', !s.playing && (await keep(T)).paused, '');
  await T.show(); await T.until(s => s.playing && s.shotLive, 6000); s = await T.s(); k = await keep(T);
  ck('seen again, it plays, and the second sound with it', s.playing && !k.paused, `playing ${s.playing} keep paused ${k.paused}`);
});
one('in the dark while the work itself sounds, a stop of the soundless sound takes nothing away: it is started again', 'android', { hash: 'r001.0003' }, async (T, ck) => {
  await T.play(); await T.until(s => s.audioLive || s.vidLive === true, 15000); await sleep(600); await T.hide(); await T.until(s => s.audioLive, 8000); await sleep(800);
  await stopKeep(T, false); await sleep(800);
  let s = await T.s(), k = await keep(T);
  ck('the call plays on and the second sound runs again', s.playing && s.resting == '' && !s.aPaused && !k.paused, `playing ${s.playing} rest '${s.resting}' keep paused ${k.paused}`);
  for (let i = 0; i < 5; i++) { await stopKeep(T, false); await sleep(450) }
  s = await T.s(); k = await keep(T);
  ck('stopped again and again, it is started three times in ten seconds and then left; the work is never stopped for it', s.playing && !s.aPaused && k.paused, `playing ${s.playing} keep paused ${k.paused}`);
});
for (const gap of [false, true]) one(`in sight a stop of the soundless sound stops nothing${gap ? ', also in a moment between two sounds' : ''}`, 'android', { hash: HEARD }, async (T, ck) => {
  await T.play(); await T.until(s => s.shotLive, 8000); await sleep(2200);
  await stopKeep(T, gap); await sleep(700);
  const s = await T.s(), k = await keep(T); ck('play is on, and the second sound runs again', s.playing && s.resting == '' && !k.paused, `playing ${s.playing} rest '${s.resting}' keep paused ${k.paused}`);
});
/* the fault this was found by: the empty sound that used to unlock the first one ended beside the second sound as it began, and the browser stopped that */
for (const [what, hash, ready] of [['a silent phone video', 'r009.0000', s => s.playMode == 'clip' && !s.cPaused], ['a line with its sound', 's002', s => s.shotLive]]) wants(`play pressed at ${what}, ten times: it starts every time | android`, async ck => {
  let bad = 0, why = '';
  for (let i = 0; i < 10; i++) { const T = await open('android', { hash }); try { await T.play(); if (!await T.until(ready, 6000)) { bad++; why = JSON.stringify(await T.s()).slice(0, 160) } else { await sleep(700); const s = await T.s(), k = await keep(T); if (!s.playing || !k || k.paused) { bad++; why = `playing ${s.playing} keep ${JSON.stringify(k)}` } } } finally { await T.close() } }
  ck('ten of ten', bad == 0, bad ? `${bad} did not: ${why}` : '');
});
one('a press on a lock screen', 'android', { hash: HEARD }, async (T, ck) => {
  await T.play(); await T.until(s => s.shotLive, 8000); await sleep(500); await T.hide(); await sleep(600);
  await T.page.evaluate(() => window.__ms.pause()); await sleep(400);
  let s = await T.s(), k = await keep(T); ck('pause on the lock screen stops both sounds', !s.playing && s.aPaused && k.paused && s.resting == '', `playing ${s.playing} rest '${s.resting}' keep paused ${k.paused}`);
  await T.page.evaluate(() => window.__audios[1].play().catch(() => { })); await sleep(400);
  ck('the second sound cannot be started from outside while play is off', (await keep(T)).paused, '');
  await T.page.evaluate(() => window.__ms.play()); await T.until(s => s.playing && s.shotLive, 6000); s = await T.s(); k = await keep(T);
  ck('play on the lock screen starts both', s.playing && !k.paused && !s.aPaused, `playing ${s.playing} keep paused ${k.paused}`);
  await T.page.evaluate(() => window.__ms.pause()); await sleep(300); await T.show(); await sleep(2500); s = await T.s();
  ck('a pause pressed there is still a pause when the page is seen', !s.playing && (await keep(T)).paused, `playing ${s.playing}`);
});

/* ---- 3. his evening: play at the landing, the screen off ---- */
const REC = () => { const a = window.__audios[0], c = document.getElementById('clip'); window.__r = []; setInterval(() => { const s = window.__t.s, k = window.__audios[1]; window.__r.push([Date.now(), s.cur, !a.paused && !a.ended, document.hidden, s.playing, s.resting, !!c && !c.paused && !c.muted && !c.ended, !!k && !k.paused]) }, 50) };
for (const prof of ['android-15', 'android-15-now', 'nothing-phone-1']) for (const lateMs of [300, 1500]) {
  wants(`play pressed at the landing, the screen off, two minutes, each piece of sound ${lateMs} ms away | ${prof}`, async ck => {
    /* a visit opens somewhere else each time. One kind of landing is left out here: a call beyond its 24th minute, because the
       stand-in for a call's video is 25 minutes long, takes the call back to its own end, and the call then never reaches the
       end of its stretch (a fault of the stand-in, not of the page: a real call's video has the call's length) */
    const far = id => /^r\d{3}\.\d{4}$/.test(id) && +id.slice(5) >= 24, opts = { query: 't_drift=6', routes: async ctx => { await ctx.route(/\/aud\//, async r => { await sleep(lateMs); await r.continue() }) } };
    let T = await open(prof, opts); for (let k = 0; k < 8 && far((await T.s()).cur); k++) { await T.close(); T = await open(prof, opts) }
    try {
      const landed = (await T.s()).cur; await T.page.evaluate(REC); await T.play(); await sleep(1500); const tD = Date.now(); await T.hide();
      await sleep(120000);
      const L = (await T.page.evaluate(() => window.__r)).filter(x => x[0] >= tD), rf = await T.refused(), ids = [...new Set(L.map(x => x[1]))];
      ck('the phone was never asked for a sound while nothing of the page played', rf.length == 0, rf.length ? `${rf.length} refused, the first after ${rf[0][2]} ms of nothing` : `${ids.length} things in two minutes`);
      ck('the second sound ran all the time', L.every(x => x[7]), `${L.filter(x => !x[7]).length} of ${L.length} moments without it`);
      ck('play never stopped and never waited', L.every(x => x[4] && !x[5]), (L.find(x => !x[4] || x[5]) || []).slice(1, 6).join(' '));
      ck('it went on through several things', ids.length >= 4, ids.join(' '));
      const on = L.filter(x => x[2] || x[6]).length / Math.max(1, L.length); let worst = 0, since = 0; for (const x of L) { if (x[2] || x[6]) since = 0; else { if (!since) since = x[0]; worst = Math.max(worst, x[0] - since) } }
      ck('and was heard most of the time', on > (lateMs > 1000 ? .7 : .85), `${Math.round(on * 100)} in 100 of the time; longest silence ${(worst / 1000).toFixed(1)} s; landed on ${landed}`);
      await T.show(); await sleep(2500); const s = await T.s(); ck('seen again, it is playing', s.playing, `playing ${s.playing} cur ${s.cur} rest '${s.resting}'`);
      ck('no error on the page', T.errors.length == 0, T.errors.join(' | '));
    } finally { await T.close() }
  });
}

/* ---- 4. the notebook ---- */
one('the notebook is off unless somebody starts it', 'android', { hash: HEARD }, async (T, ck) => {
  await T.play(); await T.until(s => s.shotLive, 8000); await T.hide(); await sleep(2500); await T.show(); await sleep(1500);
  const st = await stored(T); ck('after playing, a dark screen and a return, nothing was written down', st.on == null && st.v == null, JSON.stringify(st).slice(0, 80));
  ck('and nothing asked for it is on the page', await T.page.evaluate(() => !document.getElementById('lgd').open), '');
});
one('the notebook, started at #log: what it writes, where it stays, and how it is forgotten', 'android-15', { hash: 'log' }, async (T, ck) => {
  ck('the address opens it and leaves the bar', await T.page.evaluate(() => document.getElementById('lgd').open && location.hash == ''), await T.page.evaluate(() => location.href));
  ck('it says what it is before anything is written', await T.page.evaluate(() => /sent nowhere/.test(document.getElementById('lgtxt').textContent) && document.getElementById('lgv').hidden && !document.getElementById('lgon').hidden), '');
  let st = await stored(T); ck('opening it writes nothing', st.on == null && st.v == null, '');
  await T.page.locator('#lgon').tap(); await sleep(200); st = await stored(T);
  ck('started, it says so in this browser\'s storage and writes its first line', st.on == '1' && st.v && st.v.length == 1 && /notebook started/.test(st.v[0]) && /Android/.test(st.v[0]), (st.v || []).join(' / ').slice(0, 160));
  await T.page.locator('#lgx').tap(); await T.page.evaluate(id => window.__t.go(id, { drift: 1, play: 1 }), HEARD); await T.until(s => s.shotLive, 8000); await sleep(800);
  await T.hide(); await sleep(9000); await T.page.evaluate(() => window.__ms.pause()); await sleep(300); await T.show(); await sleep(1500);
  st = await stored(T); const all = (st.v || []).join('\n');
  for (const [what, re] of [['which thing played', /\bto m00560\b/], ['the sound beginning', / a playing /], ['the screen going dark', /SCREEN DARK/], ['the second sound', /keep play/], ['a piece of sound fetched, and how long it took', /piece r\d{3}\/\d+ \d+ KB in \d+ ms/], ['a sound stopped by the page', / a pause \|/], ['the next thing', /\bto (?!m00560)[a-z]\w+/], ['a press on the lock screen', /lock screen or key: pause/], ['the page seen again', /SEEN AGAIN/]])
    ck('it wrote down ' + what, re.test(all), re.test(all) ? '' : all.slice(-600));
  ck('every line has its time and whether the page was dark or seen', (st.v || []).every(l => /^\d\d:\d\d:\d\d\.\d{3} (dark|seen) /.test(l)), (st.v || []).find(l => !/^\d\d:\d\d:\d\d\.\d{3} (dark|seen) /.test(l)) || '');
  ck('nothing of a person is in it: no touch, no key, no position of a finger', !/pointer|touch|keydown|click|tap\b/i.test(all), '');
  /* the device takes a sound away: said as not asked for */
  await T.page.evaluate(() => window.__t.startPlay()); await T.until(s => s.shotLive || s.audioLive, 8000); await sleep(2200); await T.page.evaluate(() => window.__outside('audio')); await sleep(1300);
  st = await stored(T); ck('a sound stopped by the device is written as not asked for', /a pause NOT ASKED/.test((st.v || []).join('\n')) && /outStop/.test((st.v || []).join('\n')), (st.v || []).slice(-4).join(' / '));
  const n1 = st.v.length; await T.page.reload(); await T.page.waitForFunction(() => window.__t && window.__t.s.cur, null, { timeout: 20000 }); await T.page.evaluate(() => { location.hash = '#log' }); await sleep(1500);
  st = await stored(T); ck('it is still there after the page was closed and opened again', st.v.length > n1 && /PAGE OPENED/.test(st.v.slice(n1).join('\n')) && /notebook started/.test(st.v[0]), `${n1} lines before, ${st.v.length} after`);
  ck('opened again at #log it shows the lines and offers to copy them', await T.page.evaluate(() => { const v = document.getElementById('lgv'); return document.getElementById('lgd').open && !v.hidden && v.value.split('\n').length > 10 && !document.getElementById('lgcopy').hidden && document.getElementById('lgon').hidden }), '');
  await T.ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => { }); await T.page.locator('#lgcopy').tap(); await sleep(300);
  const msg = await T.page.evaluate(() => document.getElementById('lgmsg').textContent), clip = await T.page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  ck('Copy puts the whole of it on the clipboard, with the page and the browser named on top', /^Copied/.test(msg) && (!clip || (/^AIgorithmic Butterfly Effect, notebook \| page of /.test(clip) && /SCREEN DARK/.test(clip))), msg + ' | ' + clip.slice(0, 90));
  await T.page.locator('#lgoff').tap(); await sleep(200); st = await stored(T);
  ck('Stop and forget erases it and switches it off', st.on == null && st.v == null && await T.page.evaluate(() => document.getElementById('lgv').hidden), JSON.stringify(st).slice(0, 80));
  await T.page.locator('#lgx').tap(); await T.play(); await sleep(1500); await T.hide(); await sleep(1500); await T.show(); await sleep(1200); st = await stored(T);
  ck('and after that nothing is written again', st.on == null && st.v == null, '');
});
one('the notebook opened from a page that is already playing does not disturb it', 'android', { hash: HEARD }, async (T, ck) => {
  await T.play(); await T.until(s => s.shotLive, 8000); const was = (await T.s()).cur;
  await T.page.evaluate(() => { location.hash = '#log' }); await sleep(700); const s = await T.s();
  ck('it opens over the work, which plays on at the same thing', await T.page.evaluate(() => document.getElementById('lgd').open) && s.playing && (s.cur == was || s.shotLive), `cur ${s.cur}, was ${was}, playing ${s.playing}`);
  ck('and the address is as it was', await T.page.evaluate(() => !/log/.test(location.hash)), await T.page.evaluate(() => location.hash));
});
one('the notebook holds no more than its last 700 lines', 'desktop', { hash: 'log' }, async (T, ck) => {
  await T.page.locator('#lgon').click(); await T.page.evaluate(() => { for (let i = 0; i < 900; i++) window.__t.lg('line ' + i); window.__t.lgSave() }); const st = await stored(T);
  ck('700 lines, the newest kept', st.v.length == 700 && /line 899$/.test(st.v[699]) && /line 200$/.test(st.v[0]), `${st.v.length} lines, first '${st.v[0].slice(-10)}'`);
});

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
fs.writeFileSync(path.join(here, 'results-keep.json'), JSON.stringify(results, null, 1));
console.log(`\n${jobs.length - failed} of ${jobs.length} scenarios pass, ${passed} of ${checks} checks`);
process.exit(failed ? 1 : 0);
