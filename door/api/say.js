// POST /api/say  — leave a mark. Body: {"hears":"s013","text":"...","by":"human|ai|both|unsure","name":"...","model":"...",
//                  "theme":"t-snow or a new title","mark":"x,y x,y;...","form":"glitch:42","person":"p-...","token":"...","here":true}
import { cors, send, body, visitor, tooFast, clean, normalise, problems, claimed, shelve, stuck, newId, storageReady, site, SITE, fromOtherSite, OTHER_SITE } from './_lib.js';

export async function say(raw, v) {
  const cfg = await site('data/config.json', 60000);
  if (cfg && cfg.open === false) return [503, { ok: false, problems: ['The call is paused by its stewards right now. Nothing is lost; come back later.'] }];
  if (!storageReady()) return [503, { ok: false, problems: ['The door has no storage connected yet. Use the GitHub way described in llms.txt.'] }];
  const w = normalise(raw || {});
  let as = null;
  if (raw && raw.person && raw.token) {
    if (await claimed(raw.person, raw.token)) { as = clean(raw.person, 44); if (raw.here === true) w.here = true; }
    else return [403, { ok: false, problems: ['That claim link is not valid (or has not been published yet). Ask the author for a fresh one.'] }];
  }
  const bad = await problems(w);
  if (bad.length) return [422, { ok: false, problems: bad }];
  const slow = tooFast(v, as ? 30 : 5);
  if (slow) return [429, { ok: false, problems: [slow] }];
  const item = { kind: 'say', door: newId(), t: new Date().toISOString(), v, ...w };
  if (as) { item.as = as; item.verified = true; }
  const full = await shelve(item);
  if (full) return full;
  return [202, { ok: true, door: item.door, state: 'in the air',
    message: 'Heard. Your mark is in the air; the repository takes it in at its next sweep (meant to be hourly, sometimes a few hours), gives it a number, and the butterfly changes shape. Anything can be taken back.',
    will_appear_at: SITE }];
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { ok: false, problems: ['POST a JSON object. See ' + SITE + 'llms.txt'] });
  if (fromOtherSite(req)) return send(res, 403, { ok: false, problems: [OTHER_SITE] });
  try { const raw = await body(req, res); if (raw === null) return;
    const [code, out] = await say(raw, visitor(req)); send(res, code, out); }
  catch (e) { send(res, 500, { ok: false, problems: [stuck(e)] }); }
}
