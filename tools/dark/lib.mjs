// Shared parts of the dark-screen rehearsal: the browser, the stand-in for a phone, and the checks.
import { createRequire } from 'node:module';
import path from 'node:path';
// PLAYWRIGHT: the folder that holds the playwright package, if it is not installed beside this file. CHROME: a Chrome with H.264
// (the Chromium that Playwright downloads cannot play the stand-in videos).
const require = createRequire(process.env.PLAYWRIGHT ? path.join(process.env.PLAYWRIGHT, 'x') : import.meta.url);
export const { chromium } = require('playwright');
export const PORT = Number(process.env.PORT || 8123), BASE = `http://localhost:${PORT}/`;
export const sleep = ms => new Promise(r => setTimeout(r, ms));

/* What a device does to a page whose screen goes dark. None of this is a real phone: each line stands for a behaviour
   that browsers' makers describe, so that every order of events can be put to the page on purpose.
   pauseVideo   the browser stops a playing <video> when the page is hidden (phones do; a desktop does not)
   order        'after': the page is told it is hidden, then the video stops; 'first': the video stops, then the page is told
   late         the stop reaches the page only when it is seen again: 'before' or 'after' it is told so (a suspended script)
   resumeVideo  the browser starts the video it stopped again by itself when the page is seen (Chrome on Android)
   hiddenPlay   a <video> started while hidden: 'ok', 'pause' (starts and is stopped at once), 'reject', 'pending'
   pauseAudio   the system stops the sound too
   hiddenAudio  an <audio> started while hidden: 'ok' or 'reject'
   ua           the browser says it is Chrome on Android (the page keeps a soundless sound running there: `keep` in index.html)
   focus        Android 15 and later: an app that is not in front may begin a sound only while it is still playing one. While
                hidden, once no <audio> or <video> of the page has been playing for `grace` ms, an <audio> that is started is
                stopped again by the system at once; a playing one, also a soundless one, keeps the right. T.refused counts.
   sleep        while hidden and nothing sounds, the page is frozen (really: the browser's lifecycle switch) after `ended` ms if
                a sound ran to its end, after `paused` ms otherwise; it wakes when it is seen. T.slept counts. */
export const PROFILES = {
  'desktop':        { pauseVideo: false, hiddenPlay: 'ok' },
  'android':        { ua: true, pauseVideo: true, order: 'after', resumeVideo: true, hiddenPlay: 'pause' },
  'android-first':  { ua: true, pauseVideo: true, order: 'first', resumeVideo: true, hiddenPlay: 'pause' },
  'android-pend':   { ua: true, pauseVideo: true, order: 'after', resumeVideo: false, hiddenPlay: 'pending' },
  'iphone':         { pauseVideo: true, order: 'after', resumeVideo: false, hiddenPlay: 'reject' },
  'iphone-first':   { pauseVideo: true, order: 'first', resumeVideo: false, hiddenPlay: 'reject' },
  'iphone-late-a':  { pauseVideo: true, late: 'before', resumeVideo: false, hiddenPlay: 'reject' },
  'iphone-late-b':  { pauseVideo: true, late: 'after', resumeVideo: false, hiddenPlay: 'reject' },
  'iphone-strict':  { pauseVideo: true, order: 'after', resumeVideo: false, hiddenPlay: 'reject', pauseAudio: true, hiddenAudio: 'reject' },
  /* a phone that lets a page sleep in the dark once nothing sounds: soon after a sound has run to its own end, later after the
     page itself stopped one (11 December 2026: play stopped at the join of two ten-minute pieces of sound, m00565 and m00567) */
  'android-sleepy': { ua: true, pauseVideo: true, order: 'after', resumeVideo: true, hiddenPlay: 'pause', sleep: { ended: 250, paused: 3500 } },
  'iphone-sleepy':  { pauseVideo: true, order: 'after', resumeVideo: false, hiddenPlay: 'reject', sleep: { ended: 250, paused: 3500 } },
  /* the author's phone (a Nothing Phone 1, Android 15, Chrome 152; 11 December 2026, 21:53): in the dark play stopped where one
     sound had ended and the next had not yet begun, at the landing and in the document. What Android 15 says of itself: an app
     that is not in front and runs no foreground service is refused the sound it asks for; and Chrome runs that service only
     while something of the page plays. `grace`: how long after the last sound the right is kept (not known; two guesses). */
  'android-15':     { ua: true, pauseVideo: true, order: 'after', resumeVideo: true, hiddenPlay: 'pause', focus: { grace: 400 } },
  'android-15-now': { ua: true, pauseVideo: true, order: 'after', resumeVideo: true, hiddenPlay: 'pause', focus: { grace: 0 } },
  /* the same phone, measured (12 December 2026, through adb and Chrome's remote debugging, with the page told it is not on
     Android so that the soundless sound did not run). Chrome gives the sound back to Android a third of a second after the last
     sound of the page has stopped (abandonAudioFocus, 327 and 341 ms after the stop), and its service for playing ends with it.
     In the dark that service cannot be started again ("Background started FGS: Disallowed", ForegroundServiceStartNotAllowed),
     and a sound that is begun after that is given only for a few seconds after the screen went dark (a start 5 s after it was
     given, one 35 s after it was refused: "Focus request DENIED ... procState:12", "blocked by hardening", and Chrome stopped
     the sound 4 ms later). It does not matter how long a sound has played in between: once given back in the dark, the right
     is gone until the page is seen. `lose`: ms without a sound until it is given back; `top`: ms after going dark in which a
     new request is still granted. */
  'nothing-phone-1': { ua: true, pauseVideo: true, order: 'after', resumeVideo: true, hiddenPlay: 'pause', focus: { lose: 330, top: 6000 } },
};
export const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Mobile Safari/537.36';

const INIT = dev => {
  const D = window.__dev = Object.assign({ sysV: new Set(), sysA: new Set(), held: [], swallow: false }, dev);
  let hid = false;
  Object.defineProperty(document, 'hidden', { get: () => hid, configurable: true });
  Object.defineProperty(document, 'visibilityState', { get: () => hid ? 'hidden' : 'visible', configurable: true });
  const audios = window.__audios = [];
  /* the sound the page makes of a clip (a WAV in a blob) is kept by its address, so that a rehearsal can look into it */
  { const mk = URL.createObjectURL.bind(URL); window.__wav = {}; URL.createObjectURL = b => { const u = mk(b); if (b && b.type == 'audio/wav') window.__wav[u] = b; return u } }
  const guard = el => el.addEventListener('pause', e => { if (D.swallow) { e.stopImmediatePropagation(); D.held.push(el) } }, true);
  const A = window.Audio; window.Audio = function (...a) { const x = new A(...a); audios.push(x); guard(x); return x }; window.Audio.prototype = A.prototype;
  new MutationObserver((_, o) => { const c = document.getElementById('clip'); if (c) { guard(c); o.disconnect() } }).observe(document, { childList: true, subtree: true });
  const ms = navigator.mediaSession; window.__ms = {};
  if (ms) { const set = ms.setActionHandler.bind(ms); ms.setActionHandler = (a, f) => { window.__ms[a] = f; try { set(a, f) } catch (e) { } } }
  /* a wake lock that counts */
  const W = window.__wake = { held: 0, asked: 0, released: 0, refuse: false };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { W.asked++; if (W.refuse || hid) throw new DOMException('no', 'NotAllowedError'); W.held++; const l = new EventTarget(); l.released = false; l.release = async () => { if (l.released) return; l.released = true; W.held--; W.released++; l.dispatchEvent(new Event('release')) }; (W.all = W.all || []).push(l); return l } } });
  const play = HTMLMediaElement.prototype.play, pause = HTMLMediaElement.prototype.pause;
  window.__calls = [];
  HTMLMediaElement.prototype.play = function () {
    const v = this.tagName == 'VIDEO'; window.__calls.push([Date.now(), v ? 'v.play' : 'a.play', hid]);
    if (hid && v) {
      if (D.hiddenPlay == 'reject') return Promise.reject(new DOMException('not while hidden', 'NotAllowedError'));
      if (D.hiddenPlay == 'pending') return new Promise(() => { });
      if (D.hiddenPlay == 'pause') { const p = play.call(this); setTimeout(() => { if (hid && !this.paused) { D.sysV.add(this); pause.call(this) } }, 60); return p }
    }
    if (hid && !v && D.hiddenAudio == 'reject') return Promise.reject(new DOMException('not while hidden', 'NotAllowedError'));
    if (hid && !v && D.focus && D.focus.lose != null) { /* the measured phone: the right to sound is lost once and for the whole of the dark */
      if (!has && Date.now() - hidAt <= D.focus.top) has = true; /* still counted as in front: asked again and given */
      if (!has) { window.__refused.push([Date.now(), audios.indexOf(this), Date.now() - lastOn]);
        const p = play.call(this); setTimeout(() => { if (!this.paused) { D.sysA.add(this); pause.call(this) } }, 60); return p }
      return play.call(this) }
    if (hid && !v && D.focus && this.paused && !anyOn() && Date.now() - lastOn > D.focus.grace) { /* nothing of the page plays any more: the system gives it no sound */
      window.__refused.push([Date.now(), audios.indexOf(this), Date.now() - lastOn]);
      const p = play.call(this); setTimeout(() => { if (!this.paused) { D.sysA.add(this); pause.call(this) } }, 60); return p }
    return play.call(this)
  };
  /* is anything of the page playing (also without a sound in it), and when was that last so */
  const anyOn = () => [...audios, ...document.querySelectorAll('video')].some(e => !e.paused && !e.ended && e.readyState > 0);
  let lastOn = Date.now(), has = true, hidAt = 0; window.__refused = [];
  let wasHid = false;
  if (D.focus) setInterval(() => { if (hid && !wasHid) hidAt = Date.now(); wasHid = hid; if (!hid || anyOn()) lastOn = Date.now(); if (!hid) has = true; else if (D.focus.lose != null && Date.now() - lastOn > D.focus.lose) has = false }, 20);
  const tell = () => document.dispatchEvent(new Event('visibilitychange'));
  const sysPause = () => {
    if (D.pauseVideo) for (const v of document.querySelectorAll('video')) if (!v.paused) { D.sysV.add(v); pause.call(v) }
    if (D.pauseAudio) for (const a of audios) if (!a.paused) { D.sysA.add(a); pause.call(a) }
  };
  window.__hide = () => {
    if (hid) return;
    if (D.late) { hid = true; tell(); D.swallow = true; setTimeout(sysPause, 30); return }
    if (D.order == 'first') { sysPause(); setTimeout(() => { hid = true; tell() }, 40); return }
    hid = true; tell(); setTimeout(sysPause, 30)
  };
  window.__show = () => {
    if (!hid) return;
    const deliver = () => { D.swallow = false; for (const el of D.held.splice(0)) el.dispatchEvent(new Event('pause')) };
    if (D.late == 'before') deliver();
    hid = false; tell();
    if (D.late == 'after') setTimeout(deliver, 40);
    if (D.resumeVideo) setTimeout(() => { for (const v of D.sysV) if (v.paused) play.call(v).catch(() => { }); D.sysV.clear() }, 20); else D.sysV.clear();
    D.sysA.clear()
  };
  /* a phone that sleeps: while hidden and silent, count; past the device's patience the page is frozen from outside (__sleepNow) */
  if (D.sleep) { let since = 0; window.__quiet = 0; setInterval(() => { const els = [...audios, ...document.querySelectorAll('video')], on = els.some(e => !e.paused && !e.ended && !(e.muted && e.tagName == 'VIDEO'));
    if (!hid || on) { since = 0; return } const now = Date.now(); if (!since) since = now; window.__quiet = Math.max(window.__quiet, now - since);
    if (now - since > (audios.some(a => a.ended) ? D.sleep.ended : D.sleep.paused) && window.__sleepNow) { since = 0; window.__sleepNow() } }, 40) }
  /* what another app does when it takes the sound: the element stops, nobody on the page pressed anything */
  window.__outside = which => { const el = which == 'video' ? document.getElementById('clip') : audios[0]; if (el && !el.paused) pause.call(el) };
  /* a log of the state, four times a second */
  window.__log = [];
  window.__rec = () => { if (window.__recT) return; window.__recT = setInterval(() => { if (!window.__t) return; const s = window.__t.s; window.__log.push({ t: Date.now(), hid, p: s.playing, m: s.playMode, cur: s.cur, pos: s.playPos, vl: s.vidLive, al: s.audioLive, sl: s.shotLive, aP: s.aPaused, aT: s.aT, cP: s.cPaused, cT: s.cT, cM: s.cMuted, vr: s.vidRec, rest: s.resting, say: s.say.slice(0, 60) }) }, 250) };
};

let browser = null;
export async function open(profile, { hash = '', query = '', raw = true, sound = true, intro = false, clock = false, viewport = { width: 390, height: 844 }, routes = null } = {}) {
  if (!browser) browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--mute-audio', '--disable-background-networking', '--disable-component-update', '--no-first-run'] });
  const mobile = profile != 'desktop';
  const ctx = await browser.newContext(mobile ? { viewport, hasTouch: true, isMobile: true, ...(PROFILES[profile].ua ? { userAgent: UA_ANDROID } : {}) } : { viewport: { width: 1280, height: 800 } });
  await ctx.route(u => !/^http:\/\/localhost[:/]/.test(u.href) && !/^(data|blob):/.test(u.href), r => r.abort());
  if (routes) await routes(ctx); /* a scenario's own answers for some addresses (a late or missing file); set after the rule above, so they are asked first */
  await ctx.addInitScript(INIT, PROFILES[profile]);
  await ctx.addInitScript(([raw, sound, intro]) => { try { if (!intro) { localStorage.setItem('abe-in', '1'); localStorage.setItem('abe-hint', '1'); localStorage.setItem('abe-rkey', '1') } localStorage.setItem('abe-raw', JSON.stringify(raw)); localStorage.setItem('abe-sound', JSON.stringify(sound)) } catch (e) { } }, [raw, sound, intro]);
  const page = await ctx.newPage(); const errors = []; let cdp = null, asleep = false; const sleeps = [];
  if (PROFILES[profile].sleep) { cdp = await ctx.newCDPSession(page); await page.exposeFunction('__sleepNow', async () => { if (asleep) return; asleep = true; sleeps.push(Date.now()); try { await cdp.send('Page.setWebLifecycleState', { state: 'frozen' }) } catch (e) { } }) }
  const wake = async () => { if (asleep) { asleep = false; try { await cdp.send('Page.setWebLifecycleState', { state: 'active' }) } catch (e) { } } };
  page.on('pageerror', e => errors.push(String(e)));
  if (clock) await page.clock.install();
  const q = new URLSearchParams(query); if (!q.has('ia')) q.set('ia', BASE + 'ia/');
  await page.goto(BASE + '?' + q + (hash ? '#' + hash : ''));
  await page.waitForFunction(() => window.__t && window.__t.s.cur, null, { timeout: 20000 });
  await page.evaluate(() => window.__rec());
  const T = {
    page, ctx, errors, profile,
    s: () => page.evaluate(() => window.__t.s),
    hide: () => page.evaluate(() => window.__hide()),
    show: async () => { await wake(); return page.evaluate(() => window.__show()) },
    get slept() { return sleeps.length }, get asleep() { return asleep }, wake, refused: () => page.evaluate(() => window.__refused),
    play: async () => { if (mobile) await page.locator('#bplay').tap(); else await page.locator('#bplay').click() },
    until: async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { let s = null; try { s = await page.evaluate(() => window.__t.s) } catch (e) { } if (s && fn(s)) return true; if (Date.now() > end) return false; await sleep(120) } },
    log: () => page.evaluate(() => window.__log),
    mark: () => page.evaluate(() => window.__log.length),
    close: () => ctx.close(),
  };
  return T;
}
export async function done() { if (browser) await browser.close(); browser = null }

/* from the log between two marks: was something heard, did the place move, how long did two sounds run at once */
export function read(log, a, b) {
  const L = log.slice(a, b); let heard = 0, moved = 0, both = 0, playing = 0;
  for (let i = 1; i < L.length; i++) {
    const x = L[i - 1], y = L[i];
    const au = !y.aP && y.aT > x.aT + .05, vi = !y.cP && !y.cM && y.cT > x.cT + .05;
    if (au || vi) heard++; if (au && vi && y.vr) both++;
    if (y.pos != x.pos || y.cT > x.cT + .05 || y.cur != x.cur) moved++; if (y.p) playing++;
  }
  const n = Math.max(1, L.length - 1);
  return { n, heard: heard / n, moved: moved / n, both: both * .25, playing: playing / n, first: L[0], last: L[L.length - 1] };
}
