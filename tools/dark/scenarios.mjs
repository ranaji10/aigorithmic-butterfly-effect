// The dark-screen rehearsal: every kind of thing the stage plays, on every stand-in device, locked and unlocked twice,
// and the single cases around them. Run: node scenarios.mjs [filter] ; writes results-<label>.json
import fs from 'node:fs';
import { open, done, sleep, read, PROFILES, BASE } from './lib.mjs';
const LABEL = process.env.LABEL || 'run', FILTER = process.argv[2] || '', CONC = Number(process.env.CONC || 3);
const results = [];
const ITEMS = {
  call:       { hash: 'r001.0003', kind: 'sound', video: true, ready: s => s.vidLive === true },
  screenrec:  { hash: 'r245.0002', kind: 'sound', video: true, ready: s => s.vidLive === true },
  phonecall:  { hash: 'r248.0001', kind: 'sound', ready: s => s.audioLive },
  shot:       { hash: 'm00008', kind: 'moment', ready: s => s.shotLive },
  line:       { hash: 's002', kind: 'moment', ready: s => s.shotLive },
  clip:       { hash: 'r108.0000', kind: 'video', ready: s => s.playMode == 'clip' && !s.cPaused && s.cT > .3 },
  photo:      { hash: 'm06003', kind: 'onward', ready: s => s.playing && s.playMode == 'slide' },
  linemute:   { hash: 's029', kind: 'onward', ready: s => s.playing && s.playMode == 'slide' },
  clipmute:   { hash: 'r009.0000', kind: 'silent', ready: s => s.playMode == 'clip' && !s.cPaused && s.cT > .3 },
  callmuted:  { hash: 'r001.0003', kind: 'silent', sound: false, ready: s => s.playing && s.playMode == 'rec' && s.playPos > 181 },
  censored:   { hash: 'm06003', kind: 'silent', raw: false, ready: s => s.playing && s.playMode == 'slide' },
};
const wants = (name, fn) => { if (!FILTER || name.includes(FILTER)) jobs.push([name, fn]) }; const jobs = [];
const phone = p => PROFILES[p].pauseVideo; const strict = p => PROFILES[p].hiddenAudio == 'reject';

/* lock, wait in the dark, unlock; twice. What the author decided: with sound it is heard in the dark and playing afterwards;
   silent it waits and goes on in the same place, unless it stands in a list that holds things with sound (`onward`: since
   Amendment 31 the list goes on to the next of them); and after the screen is back it is never left paused. */
for (const [iname, it] of Object.entries(ITEMS)) for (const prof of Object.keys(PROFILES)) for (const darkS of [1.2, 5]) {
  if (darkS == 1.2 && !/^(call|clip|photo)$/.test(iname)) continue; // the quick unlock, on the three kinds that differ
  if (/silent|onward/.test(it.kind) && !/^(desktop|android|iphone|iphone-late-b)$/.test(prof)) continue; // nothing of a device's handling of sound touches what is silent
  wants(`${iname} | ${prof} | ${darkS}s dark`, async (ck) => {
    const T = await open(prof, { hash: it.hash, raw: it.raw !== false, sound: it.sound !== false });
    try {
      await T.play();
      ck('starts playing', await T.until(it.ready, 15000) || await T.until(it.ready, 5000), JSON.stringify(await T.s()).slice(0, 300));
      await sleep(600);
      for (const round of [1, 2]) {
        const s0 = await T.s(), a = await T.mark(); await T.hide(); await sleep(darkS * 1000);
        const b = await T.mark(), sd = await T.s(); await T.show(); await sleep(3000);
        const c = await T.mark(), s1 = await T.s(), log = await T.log();
        const dark = read(log, a + Math.min(8, Math.floor((b - a) / 2)), b), lateDark = read(log, Math.max(a, b - 5), b), after = read(log, Math.max(b, c - 6), c), whole = read(log, a, c);
        const R = `round ${round}: `;
        if (it.kind == 'sound' && strict(prof)) { // a device that lets no sound start in the dark: then it waits there, and goes on
          ck(R + 'waits in the dark (this device refuses the sound there)', !sd.playing && sd.resting == 'dark', `playing ${sd.playing} rest '${sd.resting}'`);
          ck(R + 'went on, did not start again', s1.playPos > s0.playPos - .5 && s1.playPos < s0.playPos + 12, `${s0.playPos.toFixed(1)} -> ${s1.playPos.toFixed(1)}`);
        } else if (it.kind == 'sound') {
          ck(R + 'heard in the dark', sd.playing && lateDark.heard >= .7, `playing ${sd.playing} heard ${lateDark.heard.toFixed(2)} mode ${sd.playMode} vl ${sd.vidLive} al ${sd.audioLive} rest '${sd.resting}'`);
          if (phone(prof) && it.video) ck(R + 'in the dark the sound comes from its pieces, not the video', sd.audioLive && !sd.aPaused && sd.cPaused, `al ${sd.audioLive} aP ${sd.aPaused} cP ${sd.cPaused}`);
          ck(R + 'went on, did not start again', s1.playPos > s0.playPos + (darkS > 2 ? 2 : .5) && s1.playPos < s0.playPos + darkS + 12, `${s0.playPos.toFixed(1)} -> ${s1.playPos.toFixed(1)}`);
        } else if (it.kind == 'moment') {
          ck(R + 'heard in the dark, or waiting at something silent', (sd.playing && lateDark.heard >= .5) || (!sd.playing && sd.resting == 'dark') || (sd.playing && lateDark.heard < .5 && whole.heard > .2), `playing ${sd.playing} heard ${lateDark.heard.toFixed(2)} rest '${sd.resting}' cur ${sd.cur}`);
        } else if (it.kind == 'video') { // a phone video with sound: since 16 December 2026 a phone hears it on in the dark from its own sound (Amendment 33; clips.mjs). Until then it waited there
          if (phone(prof) && strict(prof)) ck(R + 'waits in the dark (this device stops the video and refuses the sound there)', !sd.playing && sd.resting == 'dark' && sd.cPaused, `playing ${sd.playing} rest '${sd.resting}' cP ${sd.cPaused}`);
          else if (phone(prof)) ck(R + 'heard in the dark from its own sound, the video stopped (a phone stops a video)', sd.playing && !sd.resting && sd.cPaused && (sd.cur != s0.cur || (sd.clipSnd && !sd.aPaused && (darkS < 2 || lateDark.heard >= .7))), `playing ${sd.playing} rest '${sd.resting}' cP ${sd.cPaused} from-its-sound ${sd.clipSnd} aP ${sd.aPaused} heard ${lateDark.heard.toFixed(2)}`);
          else ck(R + 'heard in the dark', sd.playing && lateDark.heard >= .7, `playing ${sd.playing} heard ${lateDark.heard.toFixed(2)}`);
          ck(R + 'went on from the same place', s1.cur == s0.cur ? s1.cT >= s0.cT - .2 : true, `${s0.cur} ${s0.cT.toFixed(1)} -> ${s1.cur} ${s1.cT.toFixed(1)}`);
          if (phone(prof) && !strict(prof) && s1.cur == s0.cur) ck(R + 'seen again it is the video once more, and its sound has stopped', !s1.cPaused && s1.aPaused && !s1.clipSnd, `cP ${s1.cPaused} aP ${s1.aPaused} from-its-sound ${s1.clipSnd}`);
        } else if (it.kind == 'onward') { // a silent thing in a list that holds things with sound: out of sight the list goes on to the next of them (Amendment 31; list.mjs)
          ck(R + 'in the dark the list goes on to what can be heard: it never waits', sd.playing && !sd.resting && (darkS < 3.5 || round > 1 || sd.cur != s0.cur), `playing ${sd.playing} rest '${sd.resting}' cur ${s0.cur} -> ${sd.cur}`);
          if (darkS > 3.5) ck(R + 'and is heard there', whole.heard > .2, `heard ${whole.heard.toFixed(2)}`);
        } else {
          ck(R + 'waits in the dark', darkS < 3.5 ? (!sd.playing ? sd.resting == 'dark' : true) : (!sd.playing && sd.resting == 'dark'), `playing ${sd.playing} rest '${sd.resting}'`);
          ck(R + 'same place afterwards', s1.cur == sd.cur && Math.abs(s1.playPos - sd.playPos) < 45, `${sd.cur} ${sd.playPos.toFixed(1)} -> ${s1.cur} ${s1.playPos.toFixed(1)}`);
        }
        ck(R + 'playing after the screen is back', s1.playing && after.playing > .8, `playing ${s1.playing} mode ${s1.playMode} rest '${s1.resting}' say '${s1.say.slice(0, 50)}'`);
        if (it.kind == 'sound' || it.kind == 'video') ck(R + 'heard after the screen is back', after.heard >= .6, `heard ${after.heard.toFixed(2)} vl ${s1.vidLive} al ${s1.audioLive} aP ${s1.aPaused} cP ${s1.cPaused} cM ${s1.cMuted}`);
        ck(R + 'never two sounds at once', whole.both <= .6, `${whole.both}s`);
        if (it.video) { const okv = await T.until(s => s.vidLive === true && !s.cPaused && s.aPaused, 8000); ck(R + 'the video is back on the stage', okv, JSON.stringify(await T.s()).slice(0, 200)); await sleep(400) }
      }
      ck('no page error', T.errors.length == 0, T.errors.join(' | ').slice(0, 300));
    } finally { await T.close() }
  });
}

/* ---- single cases ---- */
const one = (name, prof, opts, fn) => wants(`${name} | ${prof}`, async ck => { const T = await open(prof, opts); try { await fn(T, ck); ck('no page error', T.errors.length == 0, T.errors.join(' | ').slice(0, 300)) } finally { await T.close() } });
const st = s => `playing ${s.playing} mode ${s.playMode} cur ${s.cur} pos ${s.playPos.toFixed(1)} vl ${s.vidLive} al ${s.audioLive} aP ${s.aPaused} cP ${s.cPaused} rest '${s.resting}' say '${s.say.slice(0, 60)}'`;
const vready = s => s.vidLive === true, aready = s => s.audioLive;

for (const prof of ['desktop', 'android', 'iphone']) {
  one('a press on pause before the lock stays a pause', prof, { hash: 'r001.0003' }, async (T, ck) => {
    await T.play(); await T.until(vready); await sleep(500); await T.play(); await sleep(300);
    ck('paused by the button', !(await T.s()).playing); await T.hide(); await sleep(3000); await T.show(); await sleep(2500);
    const s = await T.s(); ck('still paused after the screen is back', !s.playing, st(s));
  });
  one('lock-screen pause in the dark stays a pause; lock-screen play starts it in the dark', prof, { hash: 'r001.0003' }, async (T, ck) => {
    await T.play(); await T.until(vready); await sleep(500); await T.hide(); await sleep(2500);
    await T.page.evaluate(() => window.__ms.pause()); await sleep(600); let s = await T.s(); ck('paused from the lock screen', !s.playing, st(s));
    await T.show(); await sleep(2500); s = await T.s(); ck('still paused when seen', !s.playing, st(s));
    await T.hide(); await sleep(800); await T.page.evaluate(() => window.__ms.play()); await sleep(3000); s = await T.s();
    const L = await T.log(); const r = read(L, L.length - 8, L.length);
    ck('lock-screen play is heard in the dark', s.playing && r.heard > .7, st(s) + ' heard ' + r.heard.toFixed(2));
    await T.show(); await sleep(3000); s = await T.s(); ck('playing when seen', s.playing, st(s));
  });
  one('another app takes the sound while the page is in sight: a pause, as before', prof, { hash: 'r248.0001' }, async (T, ck) => {
    await T.play(); await T.until(aready); await sleep(800); await T.page.evaluate(() => window.__outside('audio')); await sleep(1000);
    let s = await T.s(); ck('taken as a press on pause', !s.playing && s.resting == '', st(s));
    await T.hide(); await sleep(2000); await T.show(); await sleep(2500); s = await T.s(); ck('and it stays one after a lock', !s.playing, st(s));
  });
  one('another app takes the sound while the page is out of sight: it waits and goes on when seen', prof, { hash: 'r248.0001' }, async (T, ck) => {
    await T.play(); await T.until(aready); await sleep(800); await T.hide(); await sleep(4000); const p0 = (await T.s()).playPos;
    await T.page.evaluate(() => window.__outside('audio')); await sleep(1500); let s = await T.s(); ck('waits', !s.playing && s.resting == 'dark', st(s));
    await T.show(); await sleep(3000); s = await T.s(); ck('goes on from the same place', s.playing && s.playPos >= p0 - 1 && s.playPos < p0 + 8, st(s));
  });
  one('locked before the video has taken over (a slow Internet Archive)', prof, { hash: 'r001.0003', query: 'ia=' + BASE + 'ia-slow4/' }, async (T, ck) => {
    await T.play(); await T.until(aready); await sleep(1200); let s = await T.s(); ck('the pieces of sound play, the video has not come yet', s.audioLive && s.vidLive !== true, st(s));
    const a = await T.mark(); await T.hide(); await sleep(8000); s = await T.s(); const L = await T.log(), r = read(L, L.length - 8, L.length);
    ck('heard in the dark, the video does not take over there', s.playing && r.heard > .7 && s.vidLive !== true && s.cPaused, st(s) + ' heard ' + r.heard.toFixed(2));
    await T.show(); await sleep(3000); s = await T.s(); ck('playing when seen', s.playing, st(s));
    ck('the video comes when seen', await T.until(vready, 12000), st(await T.s()));
    const L2 = await T.log(); ck('never two sounds at once', read(L2, a, L2.length).both <= .6, read(L2, a, L2.length).both + 's');
  });
  one('across the end of a ten-minute piece of sound, in the dark', prof, { hash: 'r001.0009' }, async (T, ck) => {
    await T.page.evaluate(() => window.__t.seek(591)); await sleep(500); await T.play(); await T.until(vready); await sleep(500);
    await T.hide(); await sleep(15000); const s = await T.s(), L = await T.log(), r = read(L, L.length - 8, L.length);
    ck('past second 600 and heard', s.playing && s.playPos > 601 && r.heard > .7 && s.audKey == 'r001/1', st(s) + ' key ' + s.audKey + ' heard ' + r.heard.toFixed(2));
    await T.show(); await sleep(3000); ck('playing when seen', (await T.s()).playing, st(await T.s()));
  });
  one('across a minute of the call, in the dark', prof, { hash: 'r001.0003' }, async (T, ck) => {
    await T.page.evaluate(() => window.__t.seek(236)); await sleep(500); await T.play(); await T.until(vready); await sleep(500);
    await T.hide(); await sleep(9000); const s = await T.s(), L = await T.log(), r = read(L, L.length - 8, L.length);
    ck('in the next minute and heard', s.playing && s.cur == 'r001.0004' && r.heard > .7, st(s) + ' heard ' + r.heard.toFixed(2));
    await T.show(); ck('the video is back', await T.until(vready, 12000), st(await T.s())); await sleep(1500);
    const s2 = await T.s(); ck('on the minute it had got to', s2.playing && s2.cur == 'r001.0004' && !s2.clipHidden, st(s2));
  });
  one('the sound of the stretch cannot be fetched in the dark: it waits, and tries again when seen', prof, { hash: 'r001.0009' }, async (T, ck) => {
    await T.page.evaluate(() => window.__t.seek(593)); await sleep(500); await T.play(); await T.until(vready); await sleep(500);
    await T.page.route('**/aud/r001/001.webm', r => r.abort()); await T.hide(); await sleep(14000); let s = await T.s();
    if (prof == 'desktop') { const L = await T.log(), r = read(L, L.length - 8, L.length); ck('a desktop plays the video on, with its sound', s.playing && s.vidLive === true && r.heard > .7, st(s)) }
    else ck('not walking on in silence', !s.playing ? s.resting == 'dark' : false, st(s));
    await T.page.unroute('**/aud/r001/001.webm'); await T.show(); await sleep(4000); s = await T.s(); ck('playing when seen', s.playing, st(s));
  });
  one('sound switched off, then the call in the dark: waits at its second', prof, { hash: 'r001.0003', sound: false }, async (T, ck) => {
    await T.play(); await T.until(s => s.playing && s.playPos > 181); await sleep(1500); await T.hide(); await sleep(600); const p = (await T.s()).playPos; await sleep(6000);
    let s = await T.s(); ck('waits', !s.playing && s.resting == 'dark' && Math.abs(s.playPos - p) < 40, st(s) + ' was ' + p.toFixed(1));
    await T.show(); await sleep(2500); s = await T.s(); ck('goes on', s.playing, st(s));
  });
}
for (const prof of Object.keys(PROFILES)) {
  one('left to itself (the wander), 30 s in the dark, twice', prof, { query: 't_drift=6' }, async (T, ck) => {
    await T.play(); await sleep(2500);
    for (const round of [1, 2]) {
      const a = await T.mark(); await T.hide(); await sleep(30000); const sd = await T.s(), b = await T.mark();
      const L = await T.log(); let mute = 0, worst = 0, stops = 0;
      for (let i = a + 8; i < b; i++) { const x = L[i - 1], y = L[i]; const heard = (!y.aP && y.aT > x.aT + .05) || (!y.cP && !y.cM && y.cT > x.cT + .05); if (y.p && !heard) { mute++; worst = Math.max(worst, mute) } else mute = 0; if (x.p && !y.p && y.rest != 'dark') stops++ }
      ck(`round ${round}: in the dark, never playing unheard for long`, worst * .25 <= 14, `longest ${worst * .25}s; at the end: ${st(sd)}`);
      ck(`round ${round}: in the dark, every stop is a wait`, stops == 0 && (sd.playing || sd.resting == 'dark'), `${stops} stops; ${st(sd)}`);
      await T.show(); await sleep(3500); const s = await T.s(); ck(`round ${round}: playing after the screen is back`, s.playing, st(s));
      const L2 = await T.log(); ck(`round ${round}: never two sounds at once`, read(L2, a, L2.length).both <= .6, read(L2, a, L2.length).both + 's');
      await sleep(5000);
    }
  });
}
/* a script that was really frozen (the browser's own lifecycle switch), with the media stopped by the system meanwhile */
for (const [iname, hash, ready] of [['call', 'r001.0003', vready], ['phonecall', 'r248.0001', aready], ['clip', 'r108.0000', s => s.playMode == 'clip' && !s.cPaused && s.cT > .3], ['photo', 'm06003', s => s.playing]]) for (const stopAudio of [false, true]) {
  one(`frozen for 6 s (${stopAudio ? 'video and sound stopped' : 'video stopped'}): ${iname}`, 'iphone', { hash }, async (T, ck) => {
    const cdp = await T.ctx.newCDPSession(T.page); await T.play(); await T.until(ready); await sleep(700);
    for (const round of [1, 2]) {
      await T.page.evaluate(sa => { window.__dev.pauseAudio = sa; window.__hide() }, stopAudio); await sleep(80);
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' }); await sleep(6000); await cdp.send('Page.setWebLifecycleState', { state: 'active' });
      await T.show(); await sleep(4500); const s = await T.s(), L = await T.log(), r = read(L, L.length - 6, L.length);
      ck(`round ${round}: playing after the screen is back`, s.playing, st(s));
      if (iname != 'photo') ck(`round ${round}: heard after the screen is back`, r.heard > .6, 'heard ' + r.heard.toFixed(2) + ' ' + st(s));
    }
  });
}
/* the device stops everything and the page hears of it only later, or never */
one('stopped without a word (no pause event at all), phone call', 'iphone', { hash: 'r248.0001' }, async (T, ck) => {
  await T.play(); await T.until(aready); await sleep(800);
  await T.page.evaluate(() => { window.__dev.swallow = true; window.__hide(); setTimeout(() => window.__outside('audio'), 50) }); await sleep(3000);
  await T.page.evaluate(() => { window.__dev.held.length = 0; window.__dev.swallow = false; window.__show() }); await sleep(5000);
  const s = await T.s(), L = await T.log(), r = read(L, L.length - 6, L.length); ck('playing and heard after the screen is back', s.playing && r.heard > .6, st(s) + ' heard ' + r.heard.toFixed(2));
});
one('the exhibition never waits', 'desktop', { hash: '', query: 'exhibit' }, async (T, ck) => {
  await sleep(2000); const s0 = await T.s(); await T.hide(); await sleep(5000); const s = await T.s(); ck('nothing rests in the exhibition', s.resting == '' && s.playing == s0.playing, st(s)); await T.show(); await sleep(500);
});

/* ---- run ---- */
let next = 0, t0 = Date.now();
async function worker() {
  while (next < jobs.length) {
    const [name, fn] = jobs[next++]; const checks = []; const ck = (what, ok, detail) => checks.push({ what, ok: !!ok, detail: detail || '' });
    try { await fn(ck) } catch (e) { checks.push({ what: 'ran to its end', ok: false, detail: String(e).slice(0, 300) }) }
    const bad = checks.filter(c => !c.ok); results.push({ name, ok: !bad.length, checks });
    console.log((bad.length ? 'FAIL ' : 'ok   ') + name + (bad.length ? '\n' + bad.map(c => '       - ' + c.what + ' :: ' + c.detail).join('\n') : ''));
  }
}
await Promise.all(Array.from({ length: CONC }, worker)); await done();
results.sort((a, b) => a.name < b.name ? -1 : 1);
const nC = results.reduce((n, r) => n + r.checks.length, 0), nB = results.reduce((n, r) => n + r.checks.filter(c => !c.ok).length, 0);
console.log(`\n${LABEL}: ${results.filter(r => r.ok).length} of ${results.length} scenarios pass; ${nC - nB} of ${nC} checks; ${Math.round((Date.now() - t0) / 1000)} s`);
fs.writeFileSync(new URL(`./results-${LABEL}${FILTER ? '-' + FILTER.replace(/\W+/g, '_') : ''}.json`, import.meta.url), JSON.stringify(results, null, 1));
