// The pen put down with nothing drawn (14 December 2026): play goes on where it stopped.
//   node tools/dark/pen.mjs      (the server of this folder must be running: see server.mjs)
// The author's word: whoever presses the pen and then decides not to draw should not be left with a paused stage. Taking the pen
// up stops play, as before (nothing plays while somebody draws). Putting it down again starts play where it stopped, if play was on
// when the pen went up and nothing was drawn meanwhile (or what was drawn was undone): a screenshot's sound at its second, not from
// its beginning; a recording at its second; a video where it stood. It stays paused when something drawn has not been left yet
// (its buttons stand beside the pen, and play would walk away from it), after a mark was left, when play was not on before, and
// when the visitor went to another thing with the pen up. The last block leaves a mark at a stand-in for the door that lives
// inside the test's browser: nothing is sent anywhere.
import { open, done, sleep } from './lib.mjs';
let pass = 0, fail = 0; const ok = (c, name, x) => { if (c) pass++; else { fail++; console.log('  FAIL', name, x === undefined ? '' : JSON.stringify(x)) } };
const penOn = T => T.page.evaluate(() => document.querySelector('#bpen').click());
const st = T => T.page.evaluate(() => ({ ...window.__t.s, strokes: document.body.classList.contains('drawing'), dbar: !document.querySelector('#dbar').hidden }));
const stroke = async (T) => { const b = await T.page.locator('#stage').boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await T.page.evaluate(([x, y]) => { const s = document.querySelector('#stage'); const ev = (t, x, y) => s.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, pointerId: 7, pointerType: 'touch', button: 0 }));
    ev('pointerdown', x, y); ev('pointermove', x + 30, y + 20); ev('pointermove', x + 60, y + 45); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x + 60, clientY: y + 45, pointerId: 7 })) }, [x, y]) };
const tap = async (T) => { const b = await T.page.locator('#stage').boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 3;
  await T.page.evaluate(([x, y]) => { const s = document.querySelector('#stage'); s.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, pointerId: 8, button: 0 })); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x, clientY: y, pointerId: 8 })) }, [x, y]) };
for (const prof of ['desktop', 'nothing-phone-1']) {
  console.log('==', prof);
  { // 1. a screenshot with its sound: pen up, pen down, nothing drawn
    const T = await open(prof); await T.page.evaluate(() => { window.__t.ctx = { kind: 'pics' }; return window.__t.go('m00258', { keep: 1, play: 1 }) });
    ok(await T.until(s => s.shotLive && s.aT > 0), '1 plays'); await sleep(6000); const a = await st(T);
    await penOn(T); await sleep(1200); const b = await st(T); ok(!b.playing && b.strokes && b.aPaused, '1 pen up stops play', b);
    await penOn(T); ok(await T.until(s => s.playing && s.shotLive, 6000), '1 pen down: plays again'); const c = await st(T);
    ok(c.cur == 'm00258', '1 same picture', c.cur); ok(c.aT >= a.aT - 1 && c.aT < a.aT + 4, '1 sound goes on where it stopped, not from its beginning', [a.aT, c.aT]); ok(!c.strokes, '1 pen is down');
    // then it walks on to the next picture as before
    ok(await T.until(s => s.cur == 'm00263' || s.cur == 'm00259', 40000), '1 goes on to the next thing', (await st(T)).cur); ok(!T.errors.length, '1 no error', T.errors); await T.close(); }
  { // 2. a tap by mistake on the picture, Undo
    const T = await open(prof); await T.page.evaluate(() => { window.__t.ctx = { kind: 'pics' }; return window.__t.go('m00258', { keep: 1, play: 1 }) });
    await T.until(s => s.shotLive && s.aT > 0); await sleep(3000); await tap(T); await sleep(700); const b = await st(T); ok(!b.playing && b.strokes, '2 a tap stops play and takes the pen up', b);
    await T.page.evaluate(() => document.querySelector('#dundo').click()); ok(await T.until(s => s.playing && s.shotLive, 6000), '2 undo: plays again'); ok((await st(T)).cur == 'm00258', '2 same picture'); await T.close(); }
  { // 3. something drawn and not left: stays paused; then undone with the pen up and pen down: goes on
    const T = await open(prof); await T.page.evaluate(() => { window.__t.ctx = { kind: 'pics' }; return window.__t.go('m00258', { keep: 1, play: 1 }) });
    await T.until(s => s.shotLive && s.aT > 0); await sleep(2000); await penOn(T); await sleep(500); await stroke(T); await sleep(300); await penOn(T); await sleep(2500);
    const b = await st(T); ok(!b.playing && !b.strokes && b.dbar, '3 a drawing not yet left: paused beside it', b);
    await penOn(T); await sleep(300); await T.page.evaluate(() => document.querySelector('#dundo').click()); await sleep(300); const m = await st(T); ok(m.strokes && !m.playing, '3 undone after a real stroke: the pen stays up', m);
    await penOn(T); await sleep(2500); const c = await st(T); ok(!c.playing, '3 that second pen-up began while paused: stays paused', c); await T.close(); }
  { // 3b. pen up while playing, a stroke, undone, pen down: goes on
    const T = await open(prof); await T.page.evaluate(() => { window.__t.ctx = { kind: 'pics' }; return window.__t.go('m00258', { keep: 1, play: 1 }) });
    await T.until(s => s.shotLive && s.aT > 0); await sleep(2000); await penOn(T); await sleep(400); await stroke(T); await sleep(300); await T.page.evaluate(() => document.querySelector('#dundo').click()); await sleep(300); await penOn(T);
    ok(await T.until(s => s.playing, 5000), '3b drawn, undone, pen down: plays again'); await T.close(); }
  { // 4. not playing before the pen: stays paused
    const T = await open(prof); await T.page.evaluate(() => { window.__t.ctx = { kind: 'pics' }; return window.__t.go('m00258', { keep: 1 }) }); await sleep(1200); await T.page.evaluate(() => window.__t.stopPlay()); await sleep(300);
    await penOn(T); await sleep(500); await penOn(T); await sleep(2500); ok(!(await st(T)).playing, '4 was paused: stays paused'); await T.close(); }
  { // 5. a voice memo (sound in pieces): goes on at its second
    const T = await open(prof); await T.page.evaluate(() => window.__t.go('r065.0003', { play: 1 })); ok(await T.until(s => s.audioLive && s.playPos > 185, 15000), '5 memo plays'); const a = await st(T);
    await penOn(T); await sleep(1500); ok(!(await st(T)).playing, '5 pen up stops'); await penOn(T); ok(await T.until(s => s.playing && s.audioLive, 8000), '5 pen down: plays again'); await sleep(600); const c = await st(T);
    ok(c.cur == 'r065.0003' && c.playPos >= a.playPos - .5 && c.playPos < a.playPos + 5, '5 from the same second', [a.playPos, c.playPos]); ok(!T.errors.length, '5 no error', T.errors); await T.close(); }
  { // 6. a phone video with sound
    const T = await open(prof); await T.page.evaluate(() => window.__t.go('r108.0000', { play: 1 })); ok(await T.until(s => s.playMode == 'clip' && !s.cPaused && s.cT > 3, 20000), '6 video plays', await st(T)); const a = await st(T);
    await penOn(T); await sleep(1200); const b = await st(T); ok(!b.playing && b.cPaused, '6 pen up stops', b); await penOn(T); ok(await T.until(s => s.playing && !s.cPaused && !s.clipHidden, 8000), '6 pen down: plays again', await st(T)); await sleep(500); const c = await st(T);
    ok(c.cT >= a.cT - .5 && c.cT < a.cT + 4, '6 from the same second', [a.cT, c.cT]); ok(!T.errors.length, '6 no error', T.errors); await T.close(); }
  { // 7. a call from its pieces of sound, left to itself (drift stays), Escape puts the pen down
    const T = await open(prof); await T.page.evaluate(() => window.__t.go('r006.0005', { play: 1, drift: 1 })); ok(await T.until(s => s.playMode == 'rec' && s.playPos > 303, 20000), '7 call plays', await st(T)); const a = await st(T);
    await penOn(T); await sleep(1000); await T.page.keyboard.press('Escape'); ok(await T.until(s => s.playing && s.playMode == 'rec', 8000), '7 Escape: plays again'); await sleep(800); const c = await st(T);
    ok(c.cur.slice(0, 4) == 'r006' && c.playPos >= a.playPos - .5 && c.playPos < a.playPos + 6, '7 from the same second', [a.playPos, c.playPos]); ok(c.drift === true, '7 still left to itself', c.drift); await T.close(); }
  { // 8. a silent picture: goes on by its clock
    const T = await open(prof); await T.page.evaluate(() => { window.__t.ctx = { kind: 'pics' }; return window.__t.go('m00254', { keep: 1, play: 1 }) }); await sleep(1500); await penOn(T); await sleep(500); await penOn(T); await sleep(400);
    const c = await st(T); ok(c.playing && c.cur == 'm00254', '8 silent picture: playing again', c); ok(await T.until(s => s.cur == 'm00255', 25000), '8 and walks on'); await T.close(); }
  { // 9. another thing reached by a key while the pen is up: no start by itself
    const T = await open(prof); await T.page.evaluate(() => { window.__t.ctx = { kind: 'pics' }; return window.__t.go('m00258', { keep: 1, play: 1 }) }); await T.until(s => s.shotLive); await penOn(T); await sleep(400); await T.page.keyboard.press('ArrowRight'); await sleep(900); await penOn(T); await sleep(2000);
    const c = await st(T); ok(!c.playing && c.cur != 'm00258', '9 moved on by hand with the pen up: stays paused', c); await T.close(); }
}

let said = 0; const PORT = Number(process.env.PORT || 8123);
const routes = async ctx => {
  await ctx.route('**/data/config.json', async r => { const x = await r.fetch(); const c = await x.json(); c.door = 'http://localhost:' + PORT + '/door'; await r.fulfill({ json: c }) });
  await ctx.route('**/door/api/say', r => { said++; r.fulfill({ json: { ok: true, door: 'stand-in-' + said } }) });
};
for (const prof of ['desktop', 'nothing-phone-1']) {
  const T = await open(prof, { routes });
  await T.page.evaluate(() => { window.__t.ctx = { kind: 'pics' }; return window.__t.go('m00258', { keep: 1, play: 1 }) });
  await T.until(s => s.shotLive && s.aT > 0); await sleep(1500);
  await T.page.evaluate(() => document.querySelector('#bpen').click()); await sleep(400);
  const b = await T.page.locator('#stage').boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await T.page.evaluate(([x, y]) => { const s = document.querySelector('#stage'); const ev = (t, x, y) => s.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, pointerId: 7, button: 0 }));
    ev('pointerdown', x, y); ev('pointermove', x + 30, y + 20); ev('pointermove', x + 60, y + 45); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x + 60, clientY: y + 45, pointerId: 7 })) }, [x, y]);
  await sleep(300); await T.page.evaluate(() => document.querySelector('#dsend').click());
  let told = ''; for (let i = 0; i < 80 && !/Heard/.test(told); i++) { await sleep(250); told = await T.page.evaluate(() => document.querySelector('#dtold').textContent) }
  await sleep(3000); const s = await T.page.evaluate(() => ({ ...window.__t.s, pen: document.body.classList.contains('drawing') }));
  console.log('==', prof, '(a mark left)'); ok(/Heard/.test(told), '10 the mark was taken by the stand-in door', told); ok(!s.pen, '10 the pen is down after it'); ok(!s.playing && s.cur == 'm00258', '10 a mark was left: it stays paused beside it', s); ok(!T.errors.length, '10 no error', T.errors);
  await T.close();
}
console.log(`pen: ${pass} passed, ${fail} failed`); await done(); process.exit(fail ? 1 : 0);
