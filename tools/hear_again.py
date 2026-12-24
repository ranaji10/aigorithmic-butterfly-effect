#!/usr/bin/env python3
"""Hearing again, December 2026: English by a better speech model, and Czech as Czech.

Runs on a machine of the archive repository's workflow "hear again" (it needs libraries and a speech model; the other
tools here need nothing but Python). It publishes nothing and prints no word it hears: the workflow encrypts each
finished file for the stewards' key before it leaves the machine, because a better model also writes down the names it
hears, and tools/hear_merge.py decides afterwards what replaces the hearing in r/<id>/voice.json.

  python3 hear_again.py --mode en --plan relisten/plan3.json   --out OUT [--shard 0/20] [--only "r010 r087"]
  python3 hear_again.py --mode cs --plan relisten/plan_cs.json --out OUT [--shard 0/8]  [--only "r025"]

mode en (sherpa-onnx, the model nemo-parakeet-tdt-0.6b-v2, in the folder --model): every window of the plan is cut into
pieces of at most 30 seconds at the quietest moment that offers itself, and each piece is written down with the second
every word begins and ends at and how sure the model was of it:
    {"id", "model", "mode": "en", "windows": [[start s, end s, [[word start s, word end s, word, sureness], ...]], ...]}

mode cs (faster-whisper large-v3): every stretch of the plan is cut the same way into pieces of at most 28 seconds; the
model is asked which language a piece is in, and a piece that may be Czech is written down as Czech:
    {"id", "model", "mode": "cs", "pieces": [{"s", "e", "said", "p": {language: share}, "segs": [[start s, end s, text,
     avg_logprob, no_speech_prob, compression_ratio], ...]}, ...]}

mode tag (sherpa-onnx, the sound tagger zipformer-small-audio-tagging, in the folder --model): every window of the first
plan in pieces of ten seconds, each with the kinds of sound a tagger hears in it (speech, music, singing ...). It is how
the stretches in which a published song plays are found: those keep their first hearing, because a better model would
write the song's words down (relisten/keep_first.json of the archive, which a steward writes after reading).
    {"id", "model", "mode": "tag", "clips": [[start s, end s, {kind: share}], ...]}

mode cs2 (faster-whisper large-v3, the same model as mode cs): the Czech heard once more, from the sound of the full-length
original at the Internet Archive instead of the small copy on the branch "audio" (one channel at 16 kbit/s, in which talk
far from the microphone is mostly gone). The plan lists ranges per recording; a range of at most 30 seconds is one piece,
a longer one is cut at its quiet moments. Ranges that follow each other are fetched as one stretch of at most ten minutes
(a "unit": the Internet Archive answers a request for a part of a file, so nothing else is downloaded), and the units are
shared out among the machines. --way names how it is heard (WAYS below). The way "far" hears every piece four
times (with the voice detector; without it; without it on sound whose steady noise was taken down; without it by the
model before this one), and --witness is the folder of a model of another kind altogether (nemo-parakeet-tdt-0.6b-v3,
which knows Czech too) whose reading is kept beside them: nobody listens to these hours, so a piece is written only
where two hearings agree (tools/hear_merge.py).
    {"id", "unit", "model", "mode": "cs2", "way", "pieces": [{"s", "e", "said", "p", "slav", "db": [level, quiet, loud],
     "vad": seconds the voice detector took for speech, "segs": [[start s, end s, text, avg_logprob, no_speech_prob,
     compression_ratio], ...], "more": {"nv": [...], "dn": [...], "v2": [...]}, "w2": the other model's text}, ...]}

A recording (in mode cs2: a unit) is written when it is finished and not before; a machine that runs out of time leaves
the rest to another run.
"""
import argparse, json, os, subprocess, sys, time, urllib.parse, urllib.request

ap = argparse.ArgumentParser()
ap.add_argument('--mode', required=True, choices=['en', 'cs', 'tag', 'cs2']); ap.add_argument('--plan', required=True); ap.add_argument('--out', required=True)
ap.add_argument('--shard', default='0/1'); ap.add_argument('--only', default=''); ap.add_argument('--skip', default='')
ap.add_argument('--model', default=''); ap.add_argument('--threads', type=int, default=4); ap.add_argument('--budget', type=float, default=17500)
ap.add_argument('--audio', default='https://raw.githubusercontent.com/ranaji10/aigorithmic-butterfly-effect-archive/audio/')
ap.add_argument('--local', default='')            # a folder holding <id>_<NNN>.webm, for a rehearsal without the network
ap.add_argument('--way', default='far')           # mode cs2: how it is heard (WAYS)
ap.add_argument('--index', default='')            # mode cs2: r/index.json of the archive, which says where a recording's original is
ap.add_argument('--ia', default='https://archive.org/download/')
ap.add_argument('--witness', default='')          # mode cs2: the folder of the second model
A = ap.parse_args()
T0 = time.time(); SR = 16000
import numpy as np

plan = json.load(open(A.plan, encoding='utf-8'))['plan']
done = set(A.skip.split())
order = sorted(plan, key=lambda r: -sum(b - a for a, b in plan[r]))
i, n = [int(x) for x in A.shard.split('/')]
load = [0.0] * n; mine = []
for r in order:                                    # heaviest first, each to the lightest machine: the same split on every machine
    k = load.index(min(load)); load[k] += sum(b - a for a, b in plan[r])
    if k == i: mine.append(r)
if A.only.strip(): mine = [r for r in A.only.split() if r in plan]
mine = [r for r in mine if r not in done]
if A.mode != 'cs2': print('machine', A.shard, ':', len(mine), 'recordings,', round(sum(b - a for r in mine for a, b in plan[r]) / 3600, 2), 'h', flush=True)
os.makedirs(A.out, exist_ok=True); os.makedirs('/tmp/aud', exist_ok=True)
_piece = {}


def piece(rid, k):
    """Ten minutes of sound (second // 600 = k) as samples; the last two are kept in memory."""
    if (rid, k) in _piece: return _piece[(rid, k)]
    p = os.path.join(A.local, '%s_%03d.webm' % (rid, k)) if A.local else '/tmp/aud/%s_%03d.webm' % (rid, k)
    x = np.zeros(0, dtype=np.float32)
    for attempt in range(4):
        try:
            if not os.path.exists(p): urllib.request.urlretrieve('%s%s/%03d.webm' % (A.audio, rid, k), p)
            r = subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-i', p, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True)
            if r.returncode != 0 and not r.stdout: raise RuntimeError(r.stderr.decode('utf-8', 'replace')[:120])
            x = np.frombuffer(r.stdout, dtype=np.float32).copy(); break
        except Exception as e:
            print('  no sound', rid, k, type(e).__name__, flush=True); time.sleep(3 * (attempt + 1))
            if not A.local:
                try: os.remove(p)
                except OSError: pass
    for key in list(_piece)[:-1]: del _piece[key]
    _piece[(rid, k)] = x
    if not A.local:
        try: os.remove(p)
        except OSError: pass
    return x


def cut(rid, a, b):
    out = []; k = int(a // 600)
    while k * 600 < b:
        x = piece(rid, k); lo = max(0, int(round((a - k * 600) * SR))); hi = min(len(x), int(round((b - k * 600) * SR)))
        if hi > lo: out.append(x[lo:hi])
        k += 1
    return np.concatenate(out) if out else np.zeros(0, dtype=np.float32)


def quiet_cuts(x, most, least):
    """Where to cut samples x into pieces of at most `most` seconds: at the quietest fifth of a second after `least`."""
    cuts = [0]; hop = SR // 20; win = SR // 5
    while len(x) - cuts[-1] > most * SR:
        lo = cuts[-1] + int(least * SR); hi = cuts[-1] + int(most * SR)
        e = [(float(np.mean(x[j:j + win] ** 2)), j) for j in range(lo, hi - win, hop)]
        cuts.append(min(e)[1] + win // 2)
    cuts.append(len(x))
    return cuts


def loud(x):
    p = float(np.percentile(np.abs(x), 99.5)) if len(x) else 0.0
    return np.clip(x * (0.5 / p), -1, 1).astype(np.float32) if p > 1e-4 else x


def keep(res, dst):
    json.dump(res, open(dst + '.part', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':')); os.replace(dst + '.part', dst)


if A.mode == 'en':
    import sherpa_onnx
    d = A.model.rstrip('/') + '/'
    R = sherpa_onnx.OfflineRecognizer.from_transducer(d + 'encoder.int8.onnx', d + 'decoder.int8.onnx', d + 'joiner.int8.onnx', d + 'tokens.txt',
                                                      num_threads=A.threads, model_type='nemo_transducer')
    NAME = 'nemo-parakeet-tdt-0.6b-v2 (sherpa-onnx, int8)'

    def words(x, t0):
        s = R.create_stream(); s.accept_waveform(SR, loud(x)); R.decode_stream(s); r = s.result
        lp = list(getattr(r, 'ys_log_probs', []) or []); du = list(getattr(r, 'durations', []) or [])
        out = []
        for j, (tok, ts) in enumerate(zip(r.tokens, r.timestamps)):
            e = ts + (du[j] if j < len(du) else 0.08); p = lp[j] if j < len(lp) else 0.0
            if tok.startswith(' ') or not out: out.append([ts, e, tok.strip(), [p]])
            else: out[-1][1] = e; out[-1][2] += tok; out[-1][3].append(p)
        return [[round(t0 + a, 2), round(t0 + b, 2), w, round(sum(p) / len(p), 2)] for a, b, w, p in out if w]

    for rid in mine:
        if time.time() - T0 > A.budget: print('out of time before', rid, flush=True); break
        t = time.time(); wins = []; nw = 0
        for a, b in plan[rid]:
            x = cut(rid, a, b); ws = []
            if len(x) >= SR * 0.4:
                c = quiet_cuts(x, 30, 18)
                for c0, c1 in zip(c, c[1:]):
                    if c1 - c0 >= SR * 0.3: ws += words(x[c0:c1], a + c0 / SR)
            wins.append([a, b, ws]); nw += len(ws)
        keep({'id': rid, 'model': NAME, 'mode': 'en', 'windows': wins, 'done': True}, os.path.join(A.out, rid + '.json'))
        print('done', rid, len(wins), 'windows,', nw, 'words,', round(time.time() - t), 's', flush=True)

elif A.mode == 'tag':
    import sherpa_onnx
    d = A.model.rstrip('/') + '/'
    T = sherpa_onnx.AudioTagging(sherpa_onnx.AudioTaggingConfig(
        model=sherpa_onnx.AudioTaggingModelConfig(zipformer=sherpa_onnx.OfflineZipformerAudioTaggingModelConfig(model=d + 'model.int8.onnx'), num_threads=A.threads),
        labels=d + 'class_labels_indices.csv', top_k=8))
    for rid in mine:
        if time.time() - T0 > A.budget: print('out of time before', rid, flush=True); break
        t = time.time(); clips = []
        for a, b in plan[rid]:
            x = cut(rid, a, b); step = 10 * SR
            for c0 in range(0, len(x), step):
                y = x[c0:c0 + step]
                if len(y) < 2 * SR: continue
                s = T.create_stream(); s.accept_waveform(SR, loud(y))
                ev = {e.name: round(float(e.prob), 2) for e in T.compute(s) if e.prob >= 0.05}
                clips.append([round(a + c0 / SR, 1), round(a + (c0 + len(y)) / SR, 1), ev])
        keep({'id': rid, 'model': 'zipformer-small-audio-tagging-2024-04-15 (sherpa-onnx, int8)', 'mode': 'tag', 'clips': clips, 'done': True}, os.path.join(A.out, rid + '.json'))
        print('done', rid, len(clips), 'pieces,', round(time.time() - t), 's', flush=True)

elif A.mode == 'cs':
    from faster_whisper import WhisperModel
    model = WhisperModel(A.model or 'large-v3', device='cpu', compute_type='int8', cpu_threads=A.threads)
    NAME = 'faster-whisper ' + (A.model or 'large-v3')
    for rid in mine:
        if time.time() - T0 > A.budget: print('out of time before', rid, flush=True); break
        t = time.time(); pieces = []
        for a, b in plan[rid]:
            x = cut(rid, a, b)
            if len(x) < SR * 0.4: continue
            c = quiet_cuts(x, 28, 16)
            for c0, c1 in zip(c, c[1:]):
                if c1 - c0 < SR * 0.4: continue
                y = x[c0:c1]; s0 = a + c0 / SR
                try:
                    said, p0, probs = model.detect_language(y)
                except Exception as e:
                    print('  detect failed', rid, round(s0), type(e).__name__, flush=True); continue
                top = {l: round(float(p), 3) for l, p in sorted(probs, key=lambda q: -q[1])[:8]}
                pc = {'s': round(s0, 2), 'e': round(a + c1 / SR, 2), 'said': said, 'p': top, 'segs': []}
                slav = sum(float(p) for l, p in probs if l in ('cs', 'sk', 'pl', 'sl', 'hr', 'bs', 'sr', 'uk', 'ru', 'bg', 'mk', 'be'))
                pc['slav'] = round(slav, 3)
                if slav >= 0.15:
                    segs, info = model.transcribe(y, language='cs', beam_size=5, vad_filter=True, vad_parameters={'min_silence_duration_ms': 400},
                                                  condition_on_previous_text=False, temperature=[0.0, 0.2, 0.4], compression_ratio_threshold=2.2,
                                                  no_speech_threshold=0.6)
                    pc['segs'] = [[round(s0 + s.start, 2), round(s0 + s.end, 2), s.text.strip(), round(s.avg_logprob, 2), round(s.no_speech_prob, 2),
                                   round(s.compression_ratio, 2)] for s in segs if s.text.strip()]
                pieces.append(pc)
        keep({'id': rid, 'model': NAME, 'mode': 'cs', 'pieces': pieces, 'done': True}, os.path.join(A.out, rid + '.json'))
        print('done', rid, len(pieces), 'pieces,', sum(1 for p in pieces if p['segs']), 'written as Czech,', round(time.time() - t), 's', flush=True)

else:
    # mode cs2: the Czech once more, from the full-length originals
    AGC = 'highpass=f=70,dynaudnorm=f=250:g=15:p=0.9:m=30'     # the quiet brought up to the loud, three to four seconds at a time
    DEN = 'highpass=f=70,afftdn=nr=12:nf=-40:tn=1,dynaudnorm=f=250:g=15:p=0.9:m=30'   # steady noise taken down first
    BASE = dict(af='', vad=0.5, sil=400, pad=400, model='large-v3', gate=0.15, more={})
    NV = dict(vad=0, wt=1, hst=2.0)                             # no voice detector: the model hears everything, guarded against writing into silence
    WAYS = {
        # The way the Czech is heard since 23 December 2026 (evening). Talk far from the microphone is too quiet for a voice
        # detector, so the model has to hear the whole piece; and a model that hears a whole quiet piece also writes sentences
        # nobody said. So every piece is heard several times and tools/hear_merge.py writes a piece only where two hearings
        # agree: "segs" with the voice detector, and under "more" three without it: the same sound ("nv"), the sound with its
        # steady noise taken down ("dn"), and the model before this one ("v2"). "w2" is a different kind of model altogether.
        # (Eight other ways were tried on a sample that evening, one thing changed at a time: the small copy as the yardstick,
        # the original with nothing else changed, each filter, voices pulled apart from everything else first, a wider search,
        # the model before this one, the model told beforehand what it would hear. They are in the copy of this tool on the
        # archive's branch "hear-far", relisten/hear_again.py, with the sample, relisten/plan_cs2_pilot.json.)
        'far': dict(BASE, af=AGC, vad=0.35, pad=300, more={'nv': dict(af=AGC, model='large-v3', **NV), 'dn': dict(af=DEN, model='large-v3', **NV),
                                                              'v2': dict(af=AGC, model='large-v2', **NV)}),
    }
    if A.way not in WAYS: sys.exit('no such way: ' + A.way)
    W = WAYS[A.way]
    from faster_whisper import WhisperModel
    from faster_whisper.vad import VadOptions, get_speech_timestamps
    _models = {}

    def model_of(name):
        if name not in _models: _models[name] = WhisperModel(name, device='cpu', compute_type='int8', cpu_threads=A.threads)
        return _models[name]

    model = model_of(W['model'])
    NAME = 'faster-whisper ' + W['model']
    REC = {r['id']: r for r in json.load(open(A.index, encoding='utf-8'))['recordings']} if A.index else {}
    PRE, POST = 8.0, 1.0                                        # sound fetched before and after a unit, so that a filter has settled when the unit begins
    second = None
    if A.witness:
        import sherpa_onnx
        d = A.witness.rstrip('/') + '/'
        R2 = sherpa_onnx.OfflineRecognizer.from_transducer(d + 'encoder.int8.onnx', d + 'decoder.int8.onnx', d + 'joiner.int8.onnx', d + 'tokens.txt',
                                                           num_threads=A.threads, model_type='nemo_transducer')

        def second(y):
            s = R2.create_stream(); s.accept_waveform(SR, loud(y)); R2.decode_stream(s); return s.result.text.strip()

    def units_of(pl):
        U = []
        for rid in sorted(pl):
            cur = None
            for a, b in sorted(pl[rid]):
                if cur and a - cur['b'] <= 20 and b - cur['a'] <= 600: cur['b'] = b; cur['r'].append([a, b])
                else: cur = {'rid': rid, 'a': a, 'b': b, 'r': [[a, b]]}; U.append(cur)
        for u in U: u['id'] = '%s_%06d' % (u['rid'], int(u['a']))
        return U

    def run(cmd):
        # A fetch that stalls is given up and tried again: ffmpeg gives a silent connection half a minute, and the whole
        # fetch a quarter of an hour. (The night of 23 December 2026 one machine of twenty took over two hours for a stretch
        # the others heard in forty minutes; a connection gone quiet is the likeliest cause, and nothing limited it then.)
        for attempt in range(5):
            try: r = subprocess.run(cmd, capture_output=True, timeout=900)
            except subprocess.TimeoutExpired: r = None
            if r is not None and r.returncode == 0 and r.stdout: return r.stdout
            print('  no sound, try', attempt + 1, flush=True); time.sleep(6 * (attempt + 1))
        return b''

    def sound(u, af):
        """The unit's sound as samples, from PRE seconds before it, through the filter `af`; and the second those samples begin at.
        ffmpeg asks the Internet Archive for the part of the file it needs and for nothing else."""
        a0 = max(0.0, u['a'] - PRE); dur = u['b'] + POST - a0
        r = REC[u['rid']]; url = A.ia + r['ia'] + '/' + urllib.parse.quote(r['file'])
        raw = run(['ffmpeg', '-nostdin', '-v', 'error', '-rw_timeout', '30000000', '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '20',
                   '-ss', '%.3f' % a0, '-i', url, '-t', '%.3f' % dur, '-vn', '-map', '0:a:0'] + (['-af', af] if af else [])
                  + ['-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'])
        return np.frombuffer(raw, dtype=np.float32).copy() if len(raw) > 4 else np.zeros(0, dtype=np.float32), a0

    def level(y):
        """How loud a piece is, and its quiet and its loud fiftieths of a second, in decibels below full."""
        f = SR // 50; k = len(y) // f
        if k < 5: return [None, None, None]
        e = 10 * np.log10(np.maximum(1e-10, np.mean(y[:k * f].reshape(k, f) ** 2, axis=1)))
        return [round(float(10 * np.log10(max(1e-10, float(np.mean(y ** 2))))), 1), round(float(np.percentile(e, 10)), 1), round(float(np.percentile(e, 95)), 1)]

    def written(m, y, a, S):
        """What a model writes for one piece, heard the way S says: [[start s, end s, text, avg_logprob, no_speech_prob, compression_ratio], ...]."""
        kw = dict(language='cs', beam_size=5, patience=1.0, condition_on_previous_text=False, temperature=[0.0, 0.2, 0.4],
                  compression_ratio_threshold=2.2, no_speech_threshold=0.6)
        if S.get('vad'): kw.update(vad_filter=True, vad_parameters={'threshold': S['vad'], 'min_silence_duration_ms': S.get('sil', 400), 'speech_pad_ms': S.get('pad', 400)})
        if S.get('wt'): kw['word_timestamps'] = True
        if S.get('hst'): kw['hallucination_silence_threshold'] = S['hst']
        segs, info = m.transcribe(y, **kw)
        return [[round(a + s.start, 2), round(a + s.end, 2), s.text.strip(), round(s.avg_logprob, 2), round(s.no_speech_prob, 2), round(s.compression_ratio, 2)]
                for s in segs if s.text.strip()]

    U = units_of(plan)
    if A.only.strip(): mineU = [u for u in U if u['rid'] in A.only.split() or u['id'] in A.only.split()]   # recordings, or single stretches (r076_017848)
    else:
        loadu = [0.0] * n; mineU = []
        for u in sorted(U, key=lambda u: (-(u['b'] - u['a']), u['id'])):       # longest first, each to the lightest machine
            k = loadu.index(min(loadu)); loadu[k] += u['b'] - u['a']
            if k == i: mineU.append(u)
    mineU = [u for u in mineU if u['id'] not in done]
    print('machine', A.shard, 'way', A.way, ':', len(mineU), 'units,', round(sum(u['b'] - u['a'] for u in mineU) / 60, 1), 'min', flush=True)
    for u in mineU:
        if time.time() - T0 > A.budget: print('out of time before', u['id'], flush=True); break
        t = time.time(); x, a0 = sound(u, W['af']); pieces = []
        if len(x) < SR: print('  nothing fetched', u['id'], flush=True); continue
        other = {}                                              # the same unit, its sound treated another way (for the hearings under "more")
        for key, S in W['more'].items():
            if S['af'] != W['af'] and S['af'] not in other:
                z, _ = sound(u, S['af']); other[S['af']] = z if abs(len(z) - len(x)) <= SR else None
        todo = []
        for a, b in u['r']:
            lo = max(0, int(round((a - a0) * SR))); hi = min(len(x), int(round((b - a0) * SR)))
            if hi - lo < SR * 0.4: continue
            if b - a <= 30: todo.append((a, b, lo, hi)); continue
            c = quiet_cuts(x[lo:hi], 28, 16)
            todo += [(a + c0 / SR, a + c1 / SR, lo + c0, lo + c1) for c0, c1 in zip(c, c[1:]) if c1 - c0 >= SR * 0.4]
        for a, b, lo, hi in todo:
            y = x[lo:hi]
            try:
                said, p0, probs = model.detect_language(y)
            except Exception as e:
                print('  detect failed', u['id'], round(a), type(e).__name__, flush=True); continue
            top = {l: round(float(p), 3) for l, p in sorted(probs, key=lambda q: -q[1])[:8]}
            slav = sum(float(p) for l, p in probs if l in ('cs', 'sk', 'pl', 'sl', 'hr', 'bs', 'sr', 'uk', 'ru', 'bg', 'mk', 'be'))
            pc = {'s': round(a, 2), 'e': round(b, 2), 'said': said, 'p': top, 'slav': round(slav, 3), 'db': level(y), 'segs': []}
            try:
                sp = get_speech_timestamps(y, VadOptions(threshold=W['vad'] or 0.35, min_silence_duration_ms=W['sil'], speech_pad_ms=W['pad']))
                pc['vad'] = round(sum(q['end'] - q['start'] for q in sp) / SR, 1)
            except Exception as e:
                pc['vad'] = None
            if slav >= W['gate']:
                try: pc['segs'] = written(model, y, a, W)
                except Exception as e: print('  not written', u['id'], round(a), type(e).__name__, flush=True)
                if W['more']: pc['more'] = {}
                for key, S in W['more'].items():
                    z = x if S['af'] == W['af'] else other.get(S['af'])
                    if z is None: continue
                    try: pc['more'][key] = written(model_of(S['model']), z[lo:hi], a, S)
                    except Exception as e: print('  not written', key, u['id'], round(a), type(e).__name__, flush=True)
                if second:
                    try: pc['w2'] = second(y)
                    except Exception as e: pc['w2'] = None
            pieces.append(pc)
        keep({'id': u['rid'], 'unit': u['id'], 'model': NAME, 'mode': 'cs2', 'way': A.way, 'pieces': pieces, 'done': True}, os.path.join(A.out, u['id'] + '.json'))
        print('done', u['id'], len(pieces), 'pieces,', sum(1 for p in pieces if p['segs'] or any((p.get('more') or {}).values())), 'with something written,', round(time.time() - t), 's', flush=True)
print('finished', flush=True)
