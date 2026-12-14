#!/usr/bin/env python3
"""Find, for every screenshot of the call, the moment of the recording it was taken at, so that the site can play the
sound of that moment under the picture instead of having a machine read the caption aloud.

    python3 tools/sound_build.py <folder of the archive repository>      writes <archive>/i/sound.json

Standard library only. It compares two machines' hearings of the same speech: the captions the 2021 caption machine
wrote (read off the screenshots, i/text.json) and what the small speech model made of the recordings in 2026
(r/<id>/voice.json). Both mishear, differently, but a run of a few shared words in the same order is rare enough to
find the place. A match is kept only if enough of the caption is found there, and if it agrees with its neighbours
in the document (screenshots were pasted more or less in the order they were taken) or is very strong by itself.

What is written, per picture number:  [recording, start s, end s, [[word, s], ...]]
  start/end: the stretch of the recording in which the words on the screenshot are spoken;
  the pairs say at which second the caption has reached which of its words (words as split at spaces), so that the
  page can light the words up as they are heard.
The same for the 98 lines of 2021 (data/seeds-2021.json), whose words are an excerpt of their screenshot's caption.

Since 14 December 2026 a second way, for the pictures whose words were not found: the clock on the picture. Almost every
screenshot of the document is the author's whole desktop, with the taskbar's clock at its foot; tools/clock_read.py reads it
into <archive>/i/clock.json and settles each recording's start by the pictures whose moment is known. Where that file exists:
  - a picture placed by its words whose clock says another minute than that moment, in a recording whose start is settled,
    is taken out and placed again here (54 of them: a phrase said again and again finds the wrong one);
  - a picture's day is taken from its neighbours in the document, which runs in the order things were taken within a section,
    and only where that leaves no doubt (DAY_SURE);
  - inside the minute its clock shows, give or take CLOCK_SLACK seconds, its words are looked for again, where a weaker match
    is safe: found, it is written like the others with a fifth value 1;
  - not found, and only in a recording whose start the clocks have settled (clock.json "start"), it is given a stretch of that
    minute, between its placed neighbours where they stand in it, with no word moments (null) and a fifth value 2: the page
    plays it and lights no word in step.
A picture whose clock minute lies in no public recording with sound stays unlisted and silent. Nothing is placed in a hidden
recording or minute (data/veiled.json).
    python3 tools/sound_build.py <archive> --check     holds every fifth sure picture back, places it by its clock alone, and
                                                        says how often that lands on the moment its words were found at;
                                                        writes nothing
"""
import collections
import datetime
import difflib
import json
import math
import os
import re
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORD = re.compile(r"[a-z']+")
RATE = 2.6            # words a second, for the stretches of a caption that found no partner
DAY_SURE = 6 * 3600   # a picture's day is taken from its neighbours only if its clock then lies this near them
CLOCK_SLACK = 20      # seconds either side of the clock's minute in which the words are looked for (60 where a recording's start is not settled)
CLOCK_WORDS = 4       # words that must be found there, and
CLOCK_SHARE = 0.15    # the share of the caption they must be
CLOCK_LEN = 20.0      # the longest stretch given to a picture placed by its clock alone
T0 = datetime.datetime(2021, 11, 1, tzinfo=datetime.timezone.utc)


def toks(s):
    return WORD.findall(s.lower().replace('’', "'"))


def main(arch, check=False):
    tx = json.load(open(os.path.join(arch, 'i/text.json'), encoding='utf-8'))['text']
    ix = json.load(open(os.path.join(arch, 'i/index.json'), encoding='utf-8'))['images']
    recs = json.load(open(os.path.join(arch, 'r/index.json'), encoding='utf-8'))['recordings']
    seeds = json.load(open(os.path.join(HERE, 'data/seeds-2021.json'), encoding='utf-8'))
    recw, aud = {}, {}
    for r in recs:
        if r['kind'] != 'call' or not r.get('aud'):
            continue
        v = json.load(open(os.path.join(arch, 'r', r['id'], 'voice.json'), encoding='utf-8'))
        ws = []
        for s, e, t in v['segs']:
            tk = toks(t)
            for i, w in enumerate(tk):
                ws.append((s + (e - s) * i / max(1, len(tk)), w))
        ws.append((ws[-1][0] + 1 if ws else 0, ''))
        recw[r['id']] = ws
        aud[r['id']] = (set(r['aud']), r['sec'])
    idx = collections.defaultdict(list)
    for rid, ws in recw.items():
        for i in range(len(ws) - 1):
            idx[ws[i][1] + ' ' + ws[i + 1][1]].append((rid, i))
    total = sum(len(v) for v in idx.values())

    def align(tk, rid, a, z):
        """Best run of the caption's words inside words a..z of a recording: (matched, [(caption index, word index), ...])."""
        ws = recw[rid]
        a, z = max(0, a), min(len(ws), z)
        sm = difflib.SequenceMatcher(None, tk, [w for _, w in ws[a:z]], autojunk=False)
        bl = [m for m in sm.get_matching_blocks() if m.size >= 2]
        # keep the blocks that lie on one line through the recording: a caption is some seconds long, not minutes
        if not bl:
            return 0, []
        core = max(bl, key=lambda m: m.size)
        bl = [m for m in bl if abs((m.b - m.a) - (core.b - core.a)) <= 25]
        return sum(m.size for m in bl), [(m.a, a + m.b, m.size) for m in bl]

    def search(tk):
        votes = collections.Counter()
        for i in range(len(tk) - 1):
            h = idx.get(tk[i] + ' ' + tk[i + 1])
            if not h or len(h) > 400:
                continue
            w = math.log(total / len(h))
            for rid, j in h:
                votes[(rid, (j - i) // 40)] += w
        best = (0, None, [])
        for (rid, b), _ in votes.most_common(4):
            m, bl = align(tk, rid, b * 40 - 40, b * 40 + len(tk) + 80)
            if m > best[0]:
                best = (m, rid, bl)
        return best

    def entry(text, rid, bl):
        """Turn matched runs into [rid, start, end, [[word index at spaces, second], ...]]."""
        ws = recw[rid]
        words = text.split()
        of = []                                   # caption-token index -> index of the word (split at spaces) it sits in
        for wi, w in enumerate(words):
            of += [wi] * len(toks(w))
        n = len(of)
        pts = []
        for a, b, size in bl:
            pts.append((a, ws[b][0]))
            pts.append((a + size - 1, ws[b + size - 1][0]))
        pts.sort()
        mono = []
        for a, t in pts:                           # time must not run backwards
            if not mono or (a > mono[-1][0] and t >= mono[-1][1]):
                mono.append((a, t))
        a0, t0 = mono[0]
        a1, t1 = mono[-1]
        start = max(0.0, t0 - min(a0 / RATE, 8.0))
        end = t1 + min((n - 1 - a1) / RATE, 6.0) + 0.4
        anchors = [[0, round(start, 1)]] + [[of[a] if a < n else len(words), round(t, 1)] for a, t in mono] + [[len(words), round(end, 1)]]
        out = []
        for w, t in anchors:
            if not out or (w >= out[-1][0] and t >= out[-1][1]):
                if out and w == out[-1][0]:
                    continue
                out.append([w, t])
        if out[-1][0] != len(words):
            out.append([len(words), round(end, 1)])
        return [rid, round(start, 1), round(end, 1), out]

    def has_sound(rid, a, b):
        hours, sec = aud[rid]
        return b <= sec + 2 and all(h in hours for h in range(int(a // 3600), int(b // 3600) + 1))

    pics = sorted(k for k in tx if ix.get(str(int(k[1:])), [0, 0, '?'])[2] == 'd')
    first = {}
    for k in pics:
        tk = toks(tx[k])
        if len(tk) < 6:
            continue
        m, rid, bl = search(tk)
        if rid:
            first[k] = (m, len(tk), rid, bl)
    strong = lambda v: v[0] >= 6 and v[0] / v[1] >= 0.4
    good = [k for k in pics if k in first and strong(first[k])]
    when = lambda k: recw[first[k][2]][first[k][3][0][1]][0]
    kept = {}
    for i, k in enumerate(good):                   # agree with a neighbour in the document, or be very strong alone
        near = [g for g in good[max(0, i - 3):i] + good[i + 1:i + 4] if first[g][2] == first[k][2] and abs(when(g) - when(k)) < 2400]
        if near or (first[k][0] >= 12 and first[k][0] / first[k][1] >= 0.7):
            kept[k] = first[k]
    # second look: a picture that found nothing sure, between two that did, is searched for only between them
    order = sorted(kept)
    import bisect
    second = 0
    for k in pics:
        if k in kept:
            continue
        tk = toks(tx[k])
        if len(tk) < 5:
            continue
        i = bisect.bisect(order, k)
        nb = [order[j] for j in (i - 1, i) if 0 <= j < len(order)]
        best = (0, None, [])
        for g in nb:
            rid = kept[g][2]
            j = kept[g][3][0][1]
            m, bl = align(tk, rid, j - 900, j + 900)          # about five minutes either side
            if m > best[0]:
                best = (m, rid, bl)
        if best[1] and best[0] >= 4 and best[0] / len(tk) >= 0.34:
            kept[k] = (best[0], len(tk), best[1], best[2])
            second += 1
    at = {}
    for k, (m, n, rid, bl) in sorted(kept.items()):
        e = entry(tx[k], rid, bl)
        if e[2] - e[1] < 1.5 or e[2] - e[1] > 75 or not has_sound(rid, e[1], e[2]):
            continue
        at[str(int(k[1:]))] = e
    by_words = len(at)
    clock = None
    if os.path.exists(os.path.join(arch, 'i/clock.json')):
        clock = json.load(open(os.path.join(arch, 'i/clock.json'), encoding='utf-8'))
    told = {}
    if clock:
        told = place_by_clock(clock, at, tx, ix, recs, recw, aud, align, entry, has_sound, check)
        if check:
            return
    lines = {}
    for s in seeds:
        k = 'm%05d' % s.get('shot', 0)
        if k not in kept or not s.get('text'):
            continue
        rid = kept[k][2]
        j = kept[k][3][0][1]
        tk = toks(s['text'])
        m, bl = align(tk, rid, j - 200, j + 300)
        if m >= 4 and m / max(1, len(tk)) >= 0.4:
            e = entry(s['text'], rid, bl)
            if 1.5 <= e[2] - e[1] <= 75 and has_sound(rid, e[1], e[2]):
                lines[s['id']] = e
    out = {
        'note': ('Where in the recordings each screenshot of the call was taken, found by comparing two hearings of the same speech: the captions '
                 'of 2021 (i/text.json) and the small speech model of 2026 (r/<id>/voice.json). n: [recording, start s, end s, [[word, s], ...]]: '
                 'the stretch in which the words on the picture are spoken, and at which second the caption has reached which of its words '
                 '(words as split at spaces). "lines": the same for the lines of 2021. Made by tools/sound_build.py in the main repository. '
                 'A picture that is not listed was not found, or was not found surely enough; nothing is played for it. A fifth value says that '
                 'the clock on the picture (i/clock.json) placed it: 1, its words were then found inside the minute the clock shows; 2, they '
                 'were not, and it has a stretch of that minute and no word moments (null).'),
        'built': datetime.date.today().isoformat(),
        'at': at, 'lines': lines}
    json.dump(out, open(os.path.join(arch, 'i/sound.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('screenshots of the document with words: %d; first look sure: %d; kept after neighbours: %d; second look: +%d; written: %d pictures, %d lines'
          % (len(first), len(good), len(kept) - second, second, len(at), len(lines)))
    if clock:
        print('by the clock on the picture: %(odd)d placed by words against their clock were taken out; %(found)d placed with their words found '
              'in the clock\'s minute, %(minute)d placed in that minute without them; %(norec)d have a clock and no public recording with sound '
              'at that minute; %(unsettled)d lie in a recording whose start is not settled; %(noday)d have a clock and no sure day; '
              '%(noclock)d have no clock read' % told)
        print('by words alone: %d; in all: %d' % (by_words - told['odd'], len(at)))


def place_by_clock(clock, at, tx, ix, recs, recw, aud, align, entry, has_sound, check=False):
    """The second way (see the head of this file). Changes `at` in place; returns what it did, in numbers."""
    gone = {}
    try:
        gone = json.load(open(os.path.join(HERE, 'data/veiled.json'), encoding='utf-8')).get('ids', {})
    except (OSError, ValueError):
        pass
    corr = clock.get('start', {})
    typical = sorted(corr.values())[len(corr) // 2] if corr else 0
    begin = {}                                    # a recording's start on the desktop's clock: seconds since 1 November, Prague
    for r in recs:
        if r['id'] in recw and r.get('start') and r['id'] not in gone:
            begin[r['id']] = ((datetime.datetime.fromisoformat(r['start'].replace('Z', '+00:00')) - T0).total_seconds() + 3600
                              + corr.get(r['id'], typical))
    length = {r['id']: r['sec'] for r in recs}
    times = {rid: [w[0] for w in ws] for rid, ws in recw.items()}
    import bisect
    doc = sorted(int(k) for k, v in ix.items() if v[2] == 'd')
    cl = {int(k): v for k, v in clock.get('at', {}).items()}
    odd = set()                                    # placed by its words in a recording whose start is settled, and its clock says another minute
    for n in doc:
        e, c = at.get(str(n)), cl.get(n)
        if e and c is not None and e[0] in corr and e[0] in begin:
            if min(abs(((c - int((begin[e[0]] + x) // 60) + 720) % 1440) - 720) for x in (e[1], e[2])) > 1:
                odd.add(n)
    held = set()
    if check:                                      # every fifth sure picture is held back and must find its way by its clock
        sure = [n for n in doc if str(n) in at and n not in odd and at[str(n)][0] in corr and n in cl]
        held = set(sure[::5])
    truth = {n: at[str(n)] for n in held}
    out = {'odd': 0, 'found': 0, 'minute': 0, 'norec': 0, 'noday': 0, 'noclock': 0, 'unsettled': 0}
    for n in list(odd) + list(held):
        if str(n) in at:
            del at[str(n)]
            out['odd'] += n in odd
    when = {}                                      # picture -> its moment on the desktop's clock, where it is known
    for n in doc:
        e = at.get(str(n))
        if e and e[0] in begin:
            when[n] = begin[e[0]] + e[1]
    anchors = sorted(when)
    A = [when[n] for n in anchors]

    def day_of(n, c, before):
        """The moment whose clock shows minute c, nearest in the document's order: after the picture before, or before the next
        placed one. None unless one day is clearly the one."""
        j = bisect.bisect(anchors, n)
        nxt = A[j] if j < len(A) else None
        cands = []
        for ref, after in ((before, True), (nxt, False)):
            if ref is None:
                continue
            d0 = int(ref // 86400)
            for d in (d0 - 1, d0, d0 + 1):
                t = d * 86400 + c * 60
                ahead = (t + 60 - ref) if after else (ref + 60 - t)        # how far on the expected side
                cost = ahead if ahead >= -300 else -3 * ahead               # going against the order costs three times as much
                cands.append((max(0, cost), t))
        if not cands:
            return None
        cands.sort()
        cost, t = cands[0]
        other = [c2 for c2, t2 in cands if abs(t2 - t) > 3600]
        if cost > DAY_SURE or (other and other[0] < 2 * cost + 3600):
            return None
        return t

    def which(t):
        for rid, s0 in begin.items():
            if s0 - 30 <= t and t + 30 <= s0 + length[rid]:
                return rid
        return None

    last = None                                    # the moment of the picture before, placed or only timed by its clock
    todo = []
    for n in doc:
        k = 'm%05d' % n
        if str(n) in at:
            if n in when:
                last = when[n]
            continue
        if gone.get(k):                            # a hidden picture is placed by nothing
            continue
        c = cl.get(n)
        if c is None:
            out['noclock'] += 1
            continue
        t = day_of(n, c, last)
        if t is None:
            out['noday'] += 1
            continue
        last = t + 30
        rid = which(t)
        if not rid:
            out['norec'] += 1
            continue
        t0 = t - begin[rid]
        slack = CLOCK_SLACK if rid in corr else 60
        lo, hi = max(0.0, t0 - slack), min(float(length[rid]), t0 + 60 + slack)
        if hi - lo < 5 or any(gone.get('%s.%04d' % (rid, m)) for m in range(int(lo // 60), int(hi // 60) + 1)):
            out['norec'] += 1
            continue
        tk = toks(tx.get(k, ''))
        e = None
        if len(tk) >= CLOCK_WORDS:
            T = times[rid]
            m, bl = align(tk, rid, bisect.bisect_left(T, lo - 12), bisect.bisect_right(T, hi + 6))
            if m >= CLOCK_WORDS and m / len(tk) >= CLOCK_SHARE:
                x = entry(tx[k], rid, bl)
                if 1.5 <= x[2] - x[1] <= 75 and x[1] >= lo - 20 and x[2] <= hi + 20 and has_sound(rid, x[1], x[2]):
                    e = x + [1]
        if e:
            at[str(n)] = e
            when[n] = begin[rid] + e[1]
            last = when[n]
            out['found'] += 1
        elif rid in corr:
            todo.append((n, rid, max(0.0, t0), min(float(length[rid]), t0 + 60)))
        else:                                      # a recording whose start no picture has settled: the clock alone is not believed there
            out['unsettled'] += 1
    # the pictures placed by their clock alone share their minute, between the placed pictures that stand in it
    placed = sorted(int(k) for k in at)
    i = 0
    while i < len(todo):
        j = i
        while j + 1 < len(todo) and todo[j + 1][1:] == todo[i][1:] and all(str(x) not in at for x in range(todo[j][0], todo[j + 1][0])):
            j += 1
        n0, rid, lo, hi = todo[i]
        p = bisect.bisect(placed, n0)
        for q, side in ((p - 1, 0), (bisect.bisect(placed, todo[j][0]), 1)):
            if 0 <= q < len(placed):
                x = at[str(placed[q])]
                if x[0] == rid:
                    if side == 0 and lo <= x[2] < hi:
                        lo = x[2]
                    if side == 1 and lo < x[1] <= hi:
                        hi = x[1]
        cnt = j - i + 1
        w = (hi - lo) / cnt
        for u in range(cnt):
            a = lo + u * w
            b = a + w
            if w > CLOCK_LEN:
                a, b = (a + b - CLOCK_LEN) / 2, (a + b + CLOCK_LEN) / 2
            elif w < 6:
                b = min(length[rid], a + 6)
            if b - a >= 1.5 and has_sound(rid, a, b):
                at[str(todo[i + u][0])] = [rid, round(a, 1), round(b, 1), None, 2]
                out['minute'] += 1
            else:
                out['norec'] += 1
        i = j + 1
    if check:
        hit = near = far = lost = 0
        for n, tr in truth.items():
            e = at.get(str(n))
            if not e:
                lost += 1
            elif e[0] != tr[0]:
                far += 1
            elif len(e) > 4 and e[4] == 1:
                hit += abs(e[1] - tr[1]) <= 5
                near += 5 < abs(e[1] - tr[1]) <= 60
                far += abs(e[1] - tr[1]) > 60
            else:
                near += (e[1] <= tr[2] + 45 and tr[1] <= e[2] + 45)
                far += not (e[1] <= tr[2] + 45 and tr[1] <= e[2] + 45)
        print('held back: %d sure pictures, placed again by their clock alone' % len(truth))
        print('  words found again within five seconds of where they were: %d' % hit)
        print('  in the right minute (the stretch within 45 seconds of the true one, or the words found up to a minute off): %d' % near)
        print('  wrong (another recording, or more than that off): %d' % far)
        print('  not placed (no sure day, or no clock): %d' % lost)
    return out


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1], '--check' in sys.argv[2:])
