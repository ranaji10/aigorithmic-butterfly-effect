// Rehearsal server for the dark-screen scenarios (Amendment 20). Nothing leaves the machine.
//   sh tools/dark/fixtures.sh                                  (once: the stand-in sound, videos and picture, made with ffmpeg)
//   node tools/dark/server.mjs <siteDir> <archiveDir> 8123 &   (archiveDir: a clone of the archive; its i/*.json and r/index.json are enough)
//   node tools/dark/scenarios.mjs [part of a name]             (every kind of thing, on every stand-in device, locked and unlocked)
//   node tools/dark/clock.mjs                                  (the thirty minutes and the two hours, with the page's clock moved by hand)
//   node tools/dark/sentence.mjs <archiveDir>                  (a sentence that is being said is heard to its end: the rule, and the page keeping it)
//   node tools/dark/radio.mjs <archiveDir>                     (Amendment 26: left to itself in the dark only what is heard; nothing said twice; the join of two pieces of sound)
//   node tools/dark/keep.mjs                                   (Amendment 27: the soundless sound under the work on a phone, and the notebook at #log)
//   node tools/dark/list.mjs <archiveDir>                      (Amendment 31: a list somebody chose, listened to in the dark, goes on to what can be heard)
//   node tools/dark/pen.mjs                                    (the pen put down with nothing drawn: play goes on where it stopped)
//   node tools/dark/clips.mjs <archiveDir>                     (Amendment 33: a story or phone video is heard from its own sound in the dark; every part of Browse, the screen dark at once)
// With ABE_AUD=<folder> the server plays the real piece of sound where that folder holds it (files named r038_012.webm), a tone otherwise.
// With ABE_CLIPS=<folder> it serves the real clip of a story or phone video where that folder holds it (files named r268.mp4), a stand-in otherwise.
// Serves the site, the archive with stand-ins for whatever is not in the clone (pictures, sound, video), and the page with a
// small window into its state (window.__t) that the live page does not have. The door is switched off: no mark can be left.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), fx = path.join(here, 'fx');
const [site, arch, portS] = process.argv.slice(2), port = Number(portS || 8123), base = `http://localhost:${port}/`;
const recs = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(arch, 'r/index.json'), 'utf8')).recordings.map(r => [r.id, r]));
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'audio/webm', '.css': 'text/css', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.md': 'text/plain; charset=utf-8', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const HOOK = `
window.__t={get s(){const o={playing,playMode,cur,resting,restAt,vidLive,vidPaused,vidRec,audioLive,shotLive,playPos,drift,RAW,soundOn,audKey,touched,wake:!!wakeL,clipHidden:clip.hidden,drawing:!!drawing,clipSnd,
  aPaused:audio.paused,aT:audio.currentTime,aEnded:audio.ended,cPaused:clip.paused,cT:clip.currentTime,cMuted:clip.muted,cEnded:clip.ended,cSrc:(clip.dataset.u||'').slice(-24),say:($('#who')||{}).textContent||'',line:($('#line')||{}).textContent||''};return o},audio,clip,
  go:(id,o)=>go(id,o),startPlay:()=>startPlay(),stopPlay:()=>stopPlay(),setRaw:v=>setRaw(v),seek:s=>seek(s),
  /* for sentence.mjs: the sentence rule's own parts, and the ways to put a chosen stretch on the stage */
  sentEnd,sentStart,sentOver,K:{HUSH,SENT_REC,SENT_SHOT,SENT_LEAD,DRIFT_REC},voice:id=>voice(id),needSound:()=>needSound(),shotSound:id=>shotSound(id),
  pickLanding:()=>pickLanding(),wander:()=>wander(),get seekAt(){return seekAt},set seekAt(v){seekAt=v},get ctx(){return ctx},set ctx(c){ctx=c},gone,
  get lit(){return tick.ws.filter(w=>w.classList.contains('on')).length},get words(){return tick.ws.length},
  /* for radio.mjs: the wander in the dark, what was just heard, and the pieces of sound at hand */
  DR,draw:d=>draw(d),HEARD,get heard(){return heard},shotAfter,CH,recById:()=>recById,hasAudio:(id,sec)=>hasAudio(recById[id],sec),nextUp:()=>nextUp(),SAID_MS,
  /* for list.mjs: what a list somebody chose goes on to out of sight (Amendment 31) */
  heardId:id=>heardId(id),picIds:()=>picIds(),nextFrom:(id,hd,d)=>{const c=cur;cur=id;try{return nextUp(hd,d)}finally{cur=c}},
  /* for clips.mjs: a clip heard from its own sound (Amendment 33) */
  clipHears:id=>clipHears(recById[id]),clipWav:(u,sec)=>clipWav(u,sec),
  /* for keep.mjs: the soundless sound's bytes, and the notebook */
  keepWav:()=>keepWav(),lg:s=>lg(s),lgSave:()=>lgSave(),LG,quiet:()=>quiet()};
`;
const send = (req, res, file, type) => {
  const size = fs.statSync(file).size, rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  res.setHeader('Content-Type', type || TYPES[path.extname(file)] || 'application/octet-stream');
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Cache-Control', 'no-store');
  if (rg && (rg[1] || rg[2])) {
    const start = rg[1] ? +rg[1] : Math.max(0, size - +rg[2]), end = rg[1] && rg[2] ? Math.min(+rg[2], size - 1) : size - 1;
    if (start > end || start >= size) { res.statusCode = 416; res.setHeader('Content-Range', `bytes */${size}`); return res.end(); }
    res.statusCode = 206; res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`); res.setHeader('Content-Length', end - start + 1);
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.setHeader('Content-Length', size); fs.createReadStream(file).pipe(res);
};
const wait = ms => new Promise(r => setTimeout(r, ms));
http.createServer(async (req, res) => {
  const u = new URL(req.url, base); let p = decodeURIComponent(u.pathname);
  const nf = () => { res.statusCode = 404; res.setHeader('Access-Control-Allow-Origin', '*'); res.end('not found'); };
  if (p === '/' || p === '/index.html') {
    let h = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
    const i = h.lastIndexOf('})();'); h = h.slice(0, i) + HOOK + h.slice(i);
    const dr = u.searchParams.get('t_drift'); if (dr) h = h.replace('DRIFT_REC=60', 'DRIFT_REC=' + (+dr));
    res.setHeader('Content-Type', TYPES['.html']); res.setHeader('Cache-Control', 'no-store'); return res.end(h);
  }
  if (p === '/data/config.json') { const c = JSON.parse(fs.readFileSync(path.join(site, p), 'utf8')); c.door = ''; res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(c)); }
  if (p === '/data/archive.json') { const a = JSON.parse(fs.readFileSync(path.join(site, p), 'utf8')); a.media = base + 'media/'; a.audio = base + 'aud/'; a.ia = base + 'ia/'; a.clips = base + 'clips/'; res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(a)); }
  let m;
  if ((m = /^\/aud(-fail|-slow(\d+))?\/(r\d{3})\/(\d{3})\.webm$/.exec(p))) { if (m[1] === '-fail') return nf(); if (m[2]) await wait(+m[2] * 1000);
    const real = process.env.ABE_AUD && path.join(process.env.ABE_AUD, m[3] + '_' + m[4] + '.webm'); /* the real piece of sound, where a folder holds it (ABE_AUD=<folder>, files named r038_012.webm) */
    return send(req, res, real && fs.existsSync(real) ? real : path.join(fx, 'tone.webm')); }
  if ((m = /^\/ia(-slow(\d+))?\/.+\.mp4$/.exec(p))) { if (m[2] && !req.headers.range?.match(/^bytes=[1-9]/)) await wait(+m[2] * 1000); return send(req, res, path.join(fx, 'call.mp4')); }
  if (p.startsWith('/ia')) return nf();
  if ((m = /^\/(clips|media)\/v\/(r\d{3})\.mp4$/.exec(p))) { const r = recs[m[2]], real = process.env.ABE_CLIPS && path.join(process.env.ABE_CLIPS, m[2] + '.mp4'); /* the real clip, where a folder holds it (ABE_CLIPS=<folder>, files named r268.mp4) */
    return send(req, res, real && fs.existsSync(real) ? real : path.join(fx, r && r.audio === false ? 'clipmute.mp4' : 'clip.mp4')); }
  if (p.startsWith('/media/')) {
    const f = path.join(arch, p.slice(7)), inside = path.relative(arch, f);
    if (!inside.startsWith('..') && !/(^|[\\/])\.git([\\/]|$)/.test(inside) && fs.existsSync(f) && fs.statSync(f).isFile()) return send(req, res, f);
    const e = path.extname(p);
    if (e === '.webp') return send(req, res, path.join(fx, 'ph.webp'));
    if (e === '.png' || e === '.jpg') return send(req, res, path.join(fx, 'ph.png'), 'image/png');
    return nf();
  }
  const f = path.join(site, p), inside = path.relative(site, f);
  if (inside.startsWith('..') || /(^|[\\/])(\.git|node_modules)([\\/]|$)/.test(inside) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return nf();
  send(req, res, f);
}).listen(port, '127.0.0.1', () => console.log('rehearsal at ' + base));
