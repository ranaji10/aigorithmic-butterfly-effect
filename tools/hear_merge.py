#!/usr/bin/env python3
"""The hearing of December 2026, put into r/<id>/voice.json: English by a better model, Czech as Czech.

Standard library only.
  python3 tools/hear_merge.py ARCHIVE_CLONE HEARD_EN_DIR HEARD_CS_DIR [PRIVATE_NAMES.txt] [--dry]

HEARD_EN_DIR and HEARD_CS_DIR hold what the archive's workflow "hear again" wrote (tools/hear_again.py), opened with the
stewards' key: <recording>.json. For every recording in HEARD_EN_DIR:

  - what was heard as Hindi or Bengali ("lang" in the voice file, "hi" or "bn") stays exactly as it is;
  - a piece of HEARD_CS_DIR is Czech where the model was sure of it (at least an even chance for Czech or a language close
    to it, and twice as likely as English and as Hindi or Bengali; in a recording that holds less than three minutes of
    such pieces, seven chances in ten and a clearer hearing) and wrote something that is no loop and none of the sentences
    such a model writes into silence; it is written as Czech, and "lang" says where: [start s, end s, "cs"]. Czech stands
    also where November had to write it as Hindi or Bengali, because those were the only languages it was allowed;
    a piece heard several times (mode cs2 of tools/hear_again.py: from the full-length original, with a voice detector
    and three times without one, and by a model of another kind) is written only where two hearings agree, see czech2()
    below: a model that hears a whole quiet piece also writes fluent sentences nobody said, and nobody listens to check;
  - a stretch listed in ARCHIVE/relisten/keep_first.json (a published song is playing) keeps the first hearing: a better
    model would write the song's words down, and those are not written here;
  - everything else is what the better English model heard: its words, set into lines that end where a sentence ends
    (. ? !), where nothing is said for 0.8 seconds, or after 16 seconds or 45 words at the longest pause;
  - hidden minutes and recordings (data/veiled.json) get no words.

The hearing as it stood before is kept beside the new one as r/<id>/voice1.json, written once and never again by this
tool, and it is what this tool reads the Hindi and Bengali from: so the merge can be run again and gives the same.
tools/veil_text.py takes the words of hidden things out of voice1.json too.

Taken out of every new line: links, mail addresses, handles, runs of seven or more digits (also said as words), and the words listed in
PRIVATE_NAMES.txt (one per line; a file on the author's drive, never in a repository). A line that spells out an address
or holds a runaway token is not taken. PRIVATE_NAMES.txt cannot know every surname a better model writes down: after
this and before anything is pushed, the scrub kept on the author's drive has to run, and a person has to read what it
prints. The scrub takes lines out, so count again after it:

  python3 tools/hear_merge.py ARCHIVE_CLONE --count

Afterwards: tools/sound_build.py, tools/themes_build.py, tools/search_build.py, tools/wingbeat.py build, and commit the
archive first.
"""
import collections, difflib, glob, json, os, re, sys, unicodedata, zlib
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
args = [a for a in sys.argv[1:] if not a.startswith('--')]; DRY = '--dry' in sys.argv


def count(arch):
    """The lines and the seconds of speech of every recording, into r/index.json and data/archive.json."""
    ip = os.path.join(arch, 'r', 'index.json'); idx = json.load(open(ip, encoding='utf-8')); n = 0
    for r in idx['recordings']:
        p = os.path.join(arch, 'r', r['id'], 'voice.json')
        if not os.path.exists(os.path.join(arch, 'r', r['id'], 'voice1.json')) or not os.path.exists(p): continue
        v = json.load(open(p, encoding='utf-8')); a, b = len(v['segs']), round(sum(s[1] - s[0] for s in v['segs']))
        if (r.get('lines'), r.get('speech_s')) != (a, b): r['lines'] = a; r['speech_s'] = b; n += 1
    json.dump(idx, open(ip, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    ap = os.path.join(ROOT, 'data', 'archive.json'); a = json.load(open(ap, encoding='utf-8'))
    a['counts']['spoken_lines'] = sum(r.get('lines', 0) for r in idx['recordings']); json.dump(a, open(ap, 'w', encoding='utf-8'), ensure_ascii=False)
    return n, a['counts']['spoken_lines']


if '--count' in sys.argv and len(args) == 1:
    print('counted again: %d recordings changed, %d spoken lines in all' % count(args[0])); sys.exit(0)
if len(args) < 3: sys.exit(__doc__)
ARCH, H_EN, H_CS = args[0], args[1], args[2]
NAMES = [l.strip() for l in open(args[3], encoding='utf-8')] if len(args) > 3 else []
NAMES = [n for n in NAMES if len(n) >= 3]
NAME_RE = re.compile(r'(?<![^\W\d_])(' + '|'.join(re.escape(n) for n in sorted(NAMES, key=len, reverse=True)) + r')(?![^\W\d_])', re.I) if NAMES else None
veiled = json.load(open(os.path.join(ROOT, 'data', 'veiled.json'), encoding='utf-8')).get('ids', {})
kf = os.path.join(ARCH, 'relisten', 'keep_first.json')
KEEP = json.load(open(kf, encoding='utf-8')).get('plan', {}) if os.path.exists(kf) else {}
HUSH, LONG_S, LONG_W = 0.8, 16.0, 45       # as HUSH in index.html; the longest line
EN = 'nemo-parakeet-tdt-0.6b-v2'; BIG = 'faster-whisper large-v3'
tok = lambda t: re.findall(r"[^\W\d_]+(?:'[^\W\d_]+)?", t.lower())
SPELT = re.compile(r'\b(?:dot|slash|tečka|lomeno|zavináč)\s+(?:com|dev|io|org|net|in|cz|co|eu|sk)\b|\b[\w-]+\.(?:io|com|org|net|dev|cz|eu|sk)\b|\bzavináč\b', re.I)


def loop(t):
    w = tok(t); n = len(w)
    if n < 6: return False
    run = best = 1
    for a, b in zip(w, w[1:]):
        run = run + 1 if a == b else 1; best = max(best, run)
    grams = collections.Counter(tuple(w[i:i + k]) for k in (1, 2, 3, 4) for i in range(n - k + 1))
    rep = max([c * len(g) for g, c in grams.items() if c >= 3 and (len(g) > 1 or c >= 5)] or [0])
    return best >= 4 or rep >= 0.5 * n or (len(t) >= 80 and len(zlib.compress(t.encode())) / len(t) < 0.38)


def runaway(t):
    """A line of the English model that is one word over and over. People do say "no, no, no, no, no, no, relax": that stays."""
    w = tok(t); run = best = 1
    for a, b in zip(w, w[1:]):
        run = run + 1 if a == b else 1; best = max(best, run)
    return best >= 12 or (len(t) >= 200 and len(zlib.compress(t.encode())) / len(t) < 0.22)


NUMW = 'zero oh one two three four five six seven eight nine'.split()
NUMRUN = re.compile(r'(?:\b(?:%s|double|triple)\b[\s,.-]*){7,}' % '|'.join(NUMW), re.I)


def spoken_number(m):
    """Seven or more digits said as words are a number somebody could call; counting up or down (one, two, three ...) is not."""
    d = [NUMW.index(w) - (1 if NUMW.index(w) > 0 else 0) for w in re.findall(r'[a-z]+', m.group(0).lower()) if w in NUMW]
    steps = set(b - a for a, b in zip(d, d[1:]))
    return m.group(0) if steps <= {1} or steps <= {-1} else ' '


def clean(t):
    if SPELT.search(t) or any(len(w) > 40 for w in t.split()): return ''
    t = re.sub(r'\b(?:https?://|www\.)\S+|\b\S+@\S+\.\S+|(?<!\w)@\w{2,}', '[link]', t)
    t = re.sub(r'(?:\d[\s().-]?){7,}', ' ', t)
    t = NUMRUN.sub(spoken_number, t)
    if NAME_RE: t = NAME_RE.sub('', t)
    t = re.sub(r'\s+([,.?!])', r'\1', re.sub(r'\s{2,}', ' ', t)); t = re.sub(r',(\s*,)+', ',', t).strip(' ,')
    return t if len(re.sub(r'[\W_]', '', t)) > 1 or t.strip('.?!,').lower() in ('i', 'a', 'o') else ''


def inside(t, ranges): return any(a <= t < b for a, b in ranges)


HI = ('hi', 'ur', 'pa', 'mr', 'ne', 'gu', 'sd', 'sa', 'bn', 'as')
STOCK = re.compile(r'^(děkuj[ie](me)?( vám)?( za pozornost)?|titulky\b.*|na shledanou|konec)[.!]?$', re.I)   # what such a model writes into silence


def czech(pc, much):
    p = pc['p']; sl = pc.get('slav', 0)
    return sl >= (0.5 if much else 0.7) and sl >= 2 * p.get('en', 0) and sl >= 2 * sum(p.get(l, 0) for l in HI)


AGREE, AGREE_WORDS, AGREE_LINE = 0.25, 4, 0.25   # see czech2()
fold = lambda t: ''.join(c for c in unicodedata.normalize('NFD', t.lower()) if unicodedata.category(c) != 'Mn')
ftok = lambda t: tok(fold(t))


def heard_too(words, other):
    """Which of `words` (a list) another hearing has too, in the same order and in runs of two or more: a set of places.
    Runs, because "a", "to", "je" and "že" stand in any two Czech sentences."""
    if not words or not other: return set()
    got = set()
    for b in difflib.SequenceMatcher(None, words, other, autojunk=False).get_matching_blocks():
        if b.size >= 2: got.update(range(b.a, b.a + b.size))
    return got


def sound_lines(segs, much):
    """The lines of one hearing that are no loop, no stock sentence, not said three times running, and sure enough."""
    said = [re.sub(r'\W+', ' ', x[2].lower()).strip() for x in segs]; out = []
    again = {i for i in range(len(said)) for j in (i - 2, i - 1, i) if j >= 0 and j + 2 < len(said) and said[j] == said[j + 1] == said[j + 2]}
    for i, x in enumerate(segs):
        if i in again: tally['Czech: a line said three times running by the model, not taken'] += 1; continue
        if loop(x[2]) or x[3] <= (-1.0 if much else -0.6) or (x[4] > 0.8 and x[3] < -0.6) or x[5] > 2.4 or STOCK.match(x[2].strip()):
            tally['Czech: a line not taken (loop, or unsure it was speech)'] += 1; continue
        if out and said[i] and said[i] == re.sub(r'\W+', ' ', out[-1][2].lower()).strip(): tally['Czech: a line said twice running, taken once'] += 1; continue
        out.append(x)
    return out


def czech2(pc, much):
    """A piece heard several times (mode cs2): the lines that stand, and which hearing they are from.

    The sound is the full-length original with its loud and its quiet evened out. "segs" is what the model wrote with a
    voice detector before it: careful, but a voice detector takes talk far from the microphone for no voice at all, and
    most of such a piece is then never heard. "nv" under "more" is the same model without the detector: it hears the far
    talk, and where there is none it writes fluent sentences anyway. On the sample of 23 December 2026 it wrote 1,411
    words where the careful hearing wrote 981, and some whole pieces of it were invention (an English sentence heard by
    the other model, six Czech ones written). Nobody listens to these hours. So a hearing is believed only as far as
    another one bears it out: "dn" (the same model on sound whose steady noise was taken down), "v2" (the model before
    it) or "w2" (a model of another kind, which tends to hear English where it is unsure and so cannot be the only
    witness). A hearing stands if at least AGREE of its words, and AGREE_WORDS of them, are found in one other hearing in
    runs of two or more; of a hearing that stands, a line is written if AGREE_LINE of its words are so found in any of
    the others. The hearing without the detector is taken where it stands and holds at least as many borne-out words as
    the careful one; otherwise the careful one, if it stands; otherwise nothing is written, and the piece is left to
    whatever the English model made of it.
    """
    more = pc.get('more') or {}
    wit = {k: ftok(' '.join(x[2] for x in more.get(k) or [] if not STOCK.match(x[2].strip()))) for k in ('dn', 'v2')}
    wit['w2'] = ftok(pc.get('w2') or '')
    best = None
    for name, segs in (('nv', more.get('nv') or []), ('vad', pc.get('segs') or [])):
        ls = sound_lines(segs, much)
        if not ls: continue
        words = []; where = []                       # the words of all lines in a row, and which line each is of
        for i, x in enumerate(ls):
            w = ftok(x[2]); words += w; where += [i] * len(w)
        if not words: continue
        got = set(); top = 0
        for k, o in wit.items():
            g = heard_too(words, o); got |= g
            if len(g) >= AGREE_WORDS and len(g) / len(words) >= AGREE: top = max(top, len(g))
        if not top: continue
        per = collections.Counter(where); hit = collections.Counter(where[j] for j in got)
        keep = [x for i, x in enumerate(ls) if per[i] and hit[i] / per[i] >= AGREE_LINE]
        tally['Czech: a line no other hearing bears out, not taken'] += len(ls) - len(keep)
        borne = sum(hit[i] for i, x in enumerate(ls) if per[i] and hit[i] / per[i] >= AGREE_LINE)
        if keep and (best is None or borne > best[2]): best = (name, keep, borne)
    if best is None:
        if any(sound_lines(x, much) for x in (more.get('nv') or [], pc.get('segs') or [])): tally['Czech plan: heard by one hearing only, not written'] += 1
        return '', []
    tally['Czech: pieces written from the hearing ' + ('without a voice detector' if best[0] == 'nv' else 'with a voice detector')] += 1
    return best[0], best[1]


def lines(words):
    """Words [[start, end, word, sureness], ...] of one unbroken run, as lines [start, end, text]."""
    out = []; cur = []

    def put(ws):
        if not ws: return
        t = ' '.join(w[2] for w in ws)
        out.append([round(ws[0][0], 1), round(max(ws[-1][1], ws[0][0] + 0.2), 1), t, sum(w[3] for w in ws) / len(ws)])

    for w in words:
        if cur and (w[0] - cur[-1][1] >= HUSH or cur[-1][2][-1:] in '.?!'):
            put(cur); cur = []
        cur.append(w)
        while len(cur) > LONG_W or cur[-1][1] - cur[0][0] > LONG_S:
            lo = max(1, len(cur) * 2 // 5)             # at the longest pause in its later part, a comma counting as one
            k = max(range(lo, len(cur)), key=lambda i: (cur[i][0] - cur[i - 1][1]) + (0.25 if cur[i - 1][2][-1:] in ',;:' else 0))
            put(cur[:k]); cur = cur[k:]
    put(cur)
    return out


tally = collections.Counter(); touched = {}; lp_all = []
for f in sorted(glob.glob(os.path.join(H_EN, 'r*.json'))):
    h = json.load(open(f, encoding='utf-8')); rid = h['id']
    p = os.path.join(ARCH, 'r', rid, 'voice.json'); p1 = os.path.join(ARCH, 'r', rid, 'voice1.json')
    if not os.path.exists(p) or not h.get('done'): continue
    if os.path.exists(p1): base = json.load(open(p1, encoding='utf-8'))
    else:
        base = json.load(open(p, encoding='utf-8'))
        if not DRY:
            b1 = dict(base); b1['kept'] = ('The hearing of this recording as it stood until 23 December 2026, kept as it was. The site reads voice.json, '
                                           'which was heard again that day (tools/hear_merge.py of the main repository).')
            json.dump(b1, open(p1, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    hidden = lambda t: bool(veiled.get(rid) or veiled.get('%s.%04d' % (rid, int(t // 60))))
    L = [(a, b) for a, b, l in base.get('lang', []) if l in ('hi', 'bn')]
    K = [(a, b) for a, b in KEEP.get(rid, [])]
    old = base.get('segs', [])
    # Czech
    CZ = []; cz = []
    # one file for a recording (mode cs), or one for each stretch of it that was heard (mode cs2: r076_016298.json)
    fcs = sorted(glob.glob(os.path.join(H_CS, rid + '.json')) + glob.glob(os.path.join(H_CS, rid + '_*.json')))
    if fcs:
        pcs = sorted((pc for fc in fcs for pc in json.load(open(fc, encoding='utf-8')).get('pieces', [])), key=lambda pc: (pc['s'], pc['e']))
        for i in range(len(pcs) - 1, 0, -1):          # a piece that stands in two files is taken once
            if (pcs[i]['s'], pcs[i]['e']) == (pcs[i - 1]['s'], pcs[i - 1]['e']): del pcs[i]
        some = lambda pc: pc['segs'] or (pc.get('more') or {}).get('nv')
        much = sum(pc['e'] - pc['s'] for pc in pcs if czech(pc, True) and some(pc)) >= 180
        for pc in pcs:
            tally['Czech plan: pieces'] += 1
            if not czech(pc, much): tally['Czech plan: not Czech, or not surely'] += 1; continue
            if 'more' in pc: heard = czech2(pc, much)[1]          # heard several times: only what two hearings agree on
            else: heard = sound_lines(pc['segs'], much)          # heard once (mode cs, the morning of 23 December 2026)
            good = []
            for s in heard:
                m = (s[0] + s[1]) / 2
                if inside(m, K) or hidden(m): continue
                t = clean(s[2])
                if t: good.append([round(s[0], 1), round(max(s[1], s[0] + 0.2), 1), t])
            if good: CZ.append((pc['s'], pc['e'])); cz += good; tally['Czech: pieces written'] += 1
            else: tally['Czech plan: nothing heard'] += 1
    inL = lambda t: inside(t, L) and not inside(t, CZ)
    stay = [s for s in old if inL((s[0] + s[1]) / 2) or inside((s[0] + s[1]) / 2, K)]
    tally['lines kept (Hindi, Bengali)'] += sum(1 for s in stay if not inside((s[0] + s[1]) / 2, K))
    tally['lines kept (a song: the first hearing)'] += sum(1 for s in stay if inside((s[0] + s[1]) / 2, K))
    tally['lines of November\'s Hindi or Bengali that are Czech'] += sum(1 for s in old if inside((s[0] + s[1]) / 2, L) and inside((s[0] + s[1]) / 2, CZ) and not inside((s[0] + s[1]) / 2, K))
    # English
    en = []
    for a, b, ws in h['windows']:
        run = []
        for w in ws + [None]:
            if w is None or inL(w[0]) or inside(w[0], CZ) or inside(w[0], K) or hidden(w[0]):
                if run: en += lines(run); run = []
                if w is not None: tally['words left out (Hindi, Bengali, Czech, a song, hidden)'] += 1
                continue
            run.append(w)
    new = []
    for s in en:
        lp_all.append(s[3])
        if runaway(s[2]): tally['English: a line that is one word over and over, not taken'] += 1; continue
        t = clean(s[2])
        if not t: tally['English: a line not taken (an address, nothing left)'] += 1; continue
        if t != s[2]: tally['English: lines with something taken out'] += 1
        new.append([s[0], s[1], t])
    segs = sorted(stay + cz + new, key=lambda s: (s[0], s[1])); kept = set(id(s) for s in stay)
    for i in range(len(segs) - 1):                    # a new line never runs into the next one; a kept line stays as it was
        if id(segs[i]) not in kept and segs[i][1] > segs[i + 1][0] > segs[i][0] + 0.2: segs[i] = [segs[i][0], segs[i + 1][0], segs[i][2]]
    lang = [[round(a, 1), round(b, 1), 'cs'] for a, b in CZ if not inside((a + b) / 2, K)]
    for a, b, l in base.get('lang', []):              # what was Hindi or Bengali stays so, except where it is Czech
        if l not in ('hi', 'bn'): continue
        parts = [(a, b)]
        for c0, c1 in CZ:
            parts = [q for x, y in parts for q in ((x, min(y, c0)), (max(x, c1), y)) if q[1] - q[0] > 0.05]
        lang += [[round(x, 1), round(y, 1), l] for x, y in parts]
    lang.sort()
    merged = []
    for l in lang:
        if merged and merged[-1][2] == l[2] and l[0] - merged[-1][1] <= 1.0: merged[-1][1] = max(merged[-1][1], l[1])
        else: merged.append(list(l))
    v = {k: x for k, x in base.items() if k not in ('note', 'model', 'model2', 'segs', 'lang', 'kept')}
    v['model'] = EN
    if merged: v['model2'] = BIG
    v['note'] = ('The voice layer: what machines made of the sound. Heard again in December 2026 by a speech model that knows English (%s); what was '
                 'heard as Hindi or Bengali in November 2026, and what is Czech, by a model that knows those languages (%s). Hindi and Bengali are '
                 'written in the English alphabet, as people type them; Czech as it is written. "lang" says where: [start s, end s, "hi", "bn" or '
                 '"cs"]. They mishear, as the 2021 caption machine did. Surnames, numbers, links and addresses are taken out. The hearing before '
                 'this one is kept as voice1.json. [start s, end s, text].') % (EN, BIG)
    v['segs'] = segs
    if merged: v['lang'] = merged
    order = ['id', 'note', 'model', 'model2', 'heard_hours', 'of_hours', 'segs', 'chat', 'lang']
    v = {k: v[k] for k in order if k in v} | {k: x for k, x in v.items() if k not in order}
    tally['lines before'] += len(old); tally['lines now'] += len(segs); tally['lines: English, new'] += len(new); tally['lines: Czech'] += len(cz)
    tally['words before'] += sum(len(s[2].split()) for s in old); tally['words now'] += sum(len(s[2].split()) for s in segs)
    tally['seconds of Czech'] += round(sum(b - a for a, b in CZ))
    touched[rid] = v
    if not DRY: json.dump(v, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
if touched and not DRY:
    ip = os.path.join(ARCH, 'r', 'index.json'); idx = json.load(open(ip, encoding='utf-8'))
    for r in idx['recordings']:
        if r['id'] in touched:
            v = touched[r['id']]; r['lines'] = len(v['segs']); r['speech_s'] = round(sum(s[1] - s[0] for s in v['segs']))
    json.dump(idx, open(ip, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    ap = os.path.join(ROOT, 'data', 'archive.json'); a = json.load(open(ap, encoding='utf-8'))
    a['counts']['spoken_lines'] = sum(r.get('lines', 0) for r in idx['recordings']); json.dump(a, open(ap, 'w', encoding='utf-8'), ensure_ascii=False)
print(('DRY RUN. ' if DRY else '') + '%d recordings' % len(touched))
for k in sorted(tally): print('  %-62s %d' % (k, tally[k]))
if lp_all:
    lp_all.sort(); print('  sureness of the English lines (mean of their words): 1%%: %.2f, 5%%: %.2f, 25%%: %.2f, median %.2f' % tuple(lp_all[int(len(lp_all) * q)] for q in (.01, .05, .25, .5)))
