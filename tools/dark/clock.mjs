// The parts of Amendment 20 that are measured in minutes and hours, with the page's clock moved by hand.
import { open, done, sleep } from './lib.mjs';
let bad = 0, n = 0; const ck = (what, ok, detail) => { n++; if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok ? '' : ' :: ' + (detail || ''))) };
const st = s => `playing ${s.playing} mode ${s.playMode} cur ${s.cur} pos ${s.playPos.toFixed(1)} rest '${s.resting}' wake ${s.wake} say '${s.say.slice(0, 70)}'`;
const W = T => T.page.evaluate(() => window.__wake.held);
const ff = async (T, ms) => { await T.page.clock.fastForward(ms); await sleep(350); await T.page.clock.fastForward(1100); await sleep(250) };

{ // the screen kept awake: thirty minutes after the last touch, only while playing and seen
  const T = await open('android', { hash: 'm06003', clock: true, sound: false }); /* with the sound switched off, so that what is silent waits out of sight: a list that holds something heard goes on to it there (Amendment 31, list.mjs), and one that holds nothing hands over to the work left to itself (Amendment 34, clips.mjs) */
  await T.page.evaluate(() => { window.__t.ctx = { kind: 'list', list: ['m06003', 'm06004', 'm06005'] } });
  ck('no lock while nothing plays', await W(T) == 0);
  await T.play(); await sleep(400); await T.page.clock.fastForward(300); await sleep(200);
  ck('held on play', await W(T) == 1, await W(T));
  await T.play(); await sleep(300); ck('let go on pause', await W(T) == 0, await W(T));
  await T.play(); await sleep(300); ck('held again on play', await W(T) == 1);
  await ff(T, 29 * 60e3); let s = await T.s(); ck('29 minutes untouched: held, playing', await W(T) == 1 && s.playing, st(s) + ' held ' + await W(T));
  await ff(T, 2 * 60e3); s = await T.s(); ck('31 minutes untouched: let go, still playing', await W(T) == 0 && s.playing, st(s) + ' held ' + await W(T));
  await T.page.mouse.move(50, 50); await T.page.dispatchEvent('body', 'pointermove'); await sleep(400); ck('a move of the pointer: held again', await W(T) == 1, await W(T));
  await T.hide(); await sleep(300); await T.page.clock.fastForward(4000); await sleep(300); s = await T.s();
  ck('out of sight: let go, and the silent picture waits', await W(T) == 0 && !s.playing && s.resting == 'dark', st(s));
  const cur = s.cur; await ff(T, 20 * 60e3); await T.show(); await sleep(500); await T.page.clock.fastForward(400); await sleep(300); s = await T.s();
  ck('seen again after 20 minutes: same picture, playing, held', s.playing && s.cur == cur && await W(T) == 1, st(s));
  await T.close();
}
{ // the long rest
  const T = await open('android', { hash: 'm06003', clock: true });
  await T.play(); await sleep(400);
  await ff(T, 119 * 60e3); let s = await T.s(); ck('1 h 59 untouched: playing', s.playing, st(s));
  await ff(T, 2 * 60e3); s = await T.s(); ck('2 h 01 untouched: stopped, the sentence stands', !s.playing && /Two hours with nobody touching anything/.test(s.say + s.line), st(s) + ' line ' + s.line.slice(0, 60));
  const cur = s.cur; await T.hide(); await sleep(200); await T.show(); await sleep(600); s = await T.s(); ck('a lock and unlock does not start it again', !s.playing, st(s));
  await T.play(); await sleep(600); s = await T.s(); ck('play: the words are back, the same picture', s.playing && s.cur == cur && !/Two hours/.test(s.say + s.line), st(s));
  await T.close();
}
{ // the long rest reaches a call that is heard in the dark, and it is not undone by the screen coming back
  const T = await open('android', { hash: 'r248.0001', clock: true });
  await T.play(); await T.until(s => s.audioLive, 15000); await T.hide(); await sleep(500);
  await ff(T, 121 * 60e3); let s = await T.s(); ck('heard in the dark for two hours untouched: stopped with the sentence', !s.playing && s.resting == 'long', st(s));
  await T.show(); await sleep(800); await T.page.clock.fastForward(3000); await sleep(400); s = await T.s(); ck('the screen coming back does not start it', !s.playing, st(s));
  await T.close();
}
{ // a soundless recording does not run on while the device sleeps
  const T = await open('android', { hash: 'r001.0003', sound: false, clock: true });
  await T.play(); await T.until(s => s.playing && s.playMode == 'rec', 15000); await T.page.clock.fastForward(1500); await sleep(300);
  const p0 = (await T.s()).playPos; await T.hide(); await sleep(300); await T.page.clock.fastForward(40 * 60e3); await sleep(300); let s = await T.s();
  ck('40 minutes out of sight: waiting at the same second', !s.playing && Math.abs(s.playPos - p0) < 60, st(s) + ' was ' + p0.toFixed(1));
  await T.show(); await sleep(600); await T.page.clock.fastForward(600); await sleep(300); s = await T.s(); ck('goes on from there', s.playing && Math.abs(s.playPos - p0) < 90, st(s));
  // ten minutes of sleep without the page being told it was hidden
  const p1 = (await T.s()).playPos; await T.page.clock.setSystemTime((await T.page.evaluate(() => Date.now())) + 600e3);
  await T.page.clock.fastForward(600); await sleep(300); s = await T.s(); ck('a jump of the clock is not time played', Math.abs(s.playPos - p1) < 120, st(s) + ' was ' + p1.toFixed(1));
  await T.close();
}
{ // the exhibition
  const T = await open('desktop', { query: 'exhibit', clock: true });
  await sleep(800); await T.page.clock.fastForward(1500); await sleep(400); ck('the exhibition holds the screen', await W(T) == 1, await W(T));
  await T.page.clock.fastForward(35 * 60e3); await sleep(400); const s = await T.s(); ck('after 35 minutes untouched: still held, nothing rests', await W(T) == 1 && s.resting == '', st(s));
  await T.close();
}
await done(); console.log(`\nclock: ${n - bad} of ${n} checks`); process.exit(bad ? 1 : 0);
