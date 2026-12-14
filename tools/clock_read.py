#!/usr/bin/env python3
"""Read the clock that stands on the screenshots of the 2021 document, and settle each call recording's true start by it.

    python3 tools/clock_read.py <folder of the archive repository>      writes <archive>/i/clock.json

Needs numpy and OpenCV (the second tool here that needs a library, after relisten.py), and the pictures themselves:
<archive>/i/w/m?????.webp of the document (group "d" in i/index.json). Nothing else is read off a picture: only the four
digits of the taskbar's clock, at the bottom right of a screenshot of the whole desktop (1600 by 900, published 1100 by 619).

Why. tools/sound_build.py finds the moment of a screenshot by the words on it, and about two thousand of the document's
pictures were not found that way (14 December 2026): the two machines heard differently, or the picture shows no caption.
But almost every one of them shows the clock of the author's desktop, and a recording's start is known, so the clock says
in which minute of which recording the picture was taken. tools/sound_build.py reads i/clock.json and places them.

How. Nobody tells this tool what a digit looks like. The pictures that sound_build.py placed surely by their words are the
teachers: their moment is known, so the minute their clock must show is known, give or take the seconds by which a
recording's stated start is off. Each digit of a picture is read by its nearest teachers (the picture itself left out), each
recording's start is then moved to where most of its pictures' clocks agree with their moments, the teachers are named again
by the corrected starts, and so on until nothing moves. This is done from three first guesses (the stated start, half a
minute and a minute later) and the run that ends with the most agreement is kept: from the stated start alone it settles a
minute early, calling a clock that shows :00 by the name :59.

What is written:
  "at":    picture number -> minutes since midnight on its clock, only where the reading is sure
  "start": recording -> seconds to add to its "start" in r/index.json (the screen's clock against the recording's own), for the
           recordings that have at least MIN_PICS teachers of which 85 in 100 agree
The teachers whose sure clock contradicts the moment their words were found at are counted and printed; sound_build.py
finds them again by itself, believes the clock, and places them anew.

Order. For a first time: sound_build.py (by words alone, since there is no i/clock.json yet), this tool, sound_build.py again.
Afterwards sound_build.py alone, unless pictures were added or a recording's start changed: then this tool first.
The clock is the author's desktop clock in Prague (CET all through that winter): a recording's start is UTC plus an hour.
"""
import datetime
import json
import os
import sys

import cv2
import numpy as np

COLS = [(51, 45), (47, 41), (42, 36), (39, 32)]   # the four digits, as columns counted from the right edge of the 1100-wide copy
ROWS = (15, 2)                                    # and the rows, counted from the bottom
K = 7                                             # teachers asked about each digit
SURE = 0.7                                        # share of their votes that must agree, for every digit
LIKE = 0.8                                        # and how like the nearest teacher a digit must look
MIN_PICS = 4
T0 = datetime.datetime(2021, 11, 1, tzinfo=datetime.timezone.utc)


def feats(path):
    im = cv2.imread(path)
    if im is None or im.shape[1] != 1100 or im.shape[0] != 619:
        return None
    h, w = im.shape[:2]
    g = cv2.cvtColor(im[h - ROWS[0]:h - ROWS[1]], cv2.COLOR_BGR2GRAY).astype(np.float32)
    out = []
    for a, b in COLS:
        p = cv2.resize(g[:, w - a:w - b], None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC).ravel()
        p = p - p.mean()
        s = float(np.linalg.norm(p))
        if s < 1e-3:
            return None
        out.append(p / s)
    return out


def digits(m):
    return np.stack([m // 600, (m // 60) % 10, (m % 60) // 10, m % 10], 1)


def minute(t):
    return np.floor(t / 60).astype(int) % 1440


def vote(sim, lab, k=K):
    """sim: queries x teachers; lab: teachers' digit. -> digit, share of the votes, likeness to the nearest."""
    o = np.argsort(-sim, 1)[:, :k]
    w = np.take_along_axis(sim, o, 1).clip(0)
    v = np.zeros((sim.shape[0], 10), np.float32)
    for j in range(k):
        np.add.at(v, (np.arange(sim.shape[0]), lab[o[:, j]]), w[:, j])
    d = v.argmax(1)
    return d, v.max(1) / np.maximum(v.sum(1), 1e-6), w[:, 0]


def main(arch):
    ix = json.load(open(os.path.join(arch, 'i/index.json'), encoding='utf-8'))['images']
    snd = json.load(open(os.path.join(arch, 'i/sound.json'), encoding='utf-8'))['at']
    recs = {r['id']: r for r in json.load(open(os.path.join(arch, 'r/index.json'), encoding='utf-8'))['recordings']}
    start = {k: (datetime.datetime.fromisoformat(r['start'].replace('Z', '+00:00')) - T0).total_seconds() + 3600
             for k, r in recs.items() if r.get('start')}
    doc = sorted(int(k) for k, v in ix.items() if v[2] == 'd')
    ids, P = [], [[], [], [], []]
    for n in doc:
        f = feats(os.path.join(arch, 'i/w/m%05d.webp' % n))
        if f is None:
            continue
        ids.append(n)
        for i in range(4):
            P[i].append(f[i])
    P = [np.array(x, np.float32) for x in P]
    at = {n: i for i, n in enumerate(ids)}
    # the teachers: placed by their words alone (no fifth value), in a recording whose start is known
    te = [n for n in ids if str(n) in snd and len(snd[str(n)]) < 5 and snd[str(n)][0] in start]
    I = np.array([at[n] for n in te])
    rid = [snd[str(n)][0] for n in te]
    a = np.array([snd[str(n)][1] for n in te])
    b = np.array([snd[str(n)][2] for n in te])
    st = np.array([start[r] for r in rid])
    names = sorted(set(rid))
    of = {r: np.array([i for i, x in enumerate(rid) if x == r]) for r in names}
    SIM = []
    for p in range(4):
        s = P[p][I] @ P[p][I].T
        np.fill_diagonal(s, -1)                    # nobody reads their own clock
        SIM.append(s)

    def read(lab):
        d = np.stack([vote(SIM[p], lab[:, p])[0] for p in range(4)], 1)
        return (d[:, 0] * 10 + d[:, 1]) * 60 + d[:, 2] * 10 + d[:, 3]

    def settle(first):
        delta = {r: float(first) for r in names}
        m = None
        for _ in range(8):
            d = np.array([delta[r] for r in rid])
            m = read(digits(minute(st + d + (a + b) / 2)))
            moved = 0
            for r in names:
                k = of[r]
                v = np.zeros(241, int)             # corrections from -60 to +180 seconds
                for i in k:
                    t = st[i] % 86400
                    lo = ((m[i] * 60 - b[i] - t + 43200) % 86400) - 43200      # the clock's minute holds a moment of the stretch
                    hi = ((m[i] * 60 + 60 - a[i] - t + 43200) % 86400) - 43200
                    lo, hi = int(np.ceil(lo)) + 60, int(np.floor(hi)) + 60
                    if hi >= 0 and lo <= 240:
                        v[max(0, lo):min(240, hi) + 1] += 1
                w = np.where(v == v.max())[0]
                new = float(w[len(w) // 2] - 60) if v.max() else delta[r]
                moved += abs(new - delta[r]) > 2
                delta[r] = new
            if not moved:
                break
        d = np.array([delta[r] for r in rid])
        fits = (m == minute(st + d + a)) | (m == minute(st + d + b)) | (m == minute(st + d + (a + b) / 2))
        return float(fits.mean()), delta, m, fits

    best = max((settle(f) for f in (0, 30, 60)), key=lambda x: x[0])
    share, delta, m, fits = best
    d = np.array([delta[r] for r in rid])
    truth = minute(st + d + (a + b) / 2)
    lab = digits(np.where(fits, m, truth))         # where the stretch crosses a minute, the clock says which of the two it was
    # a recording's correction is believed only where enough of its pictures agree
    good = {r: round(delta[r]) for r in names if len(of[r]) >= MIN_PICS and fits[of[r]].mean() >= 0.85}
    ok = np.array([rid[i] in good and bool(fits[i]) for i in range(len(te))])
    T = I[ok]                                      # the teachers of the last reading: those whose clock and moment agree
    out, sure_te = {}, 0
    for lo in range(0, len(ids), 1000):
        q = np.arange(lo, min(len(ids), lo + 1000))
        res = []
        for p in range(4):
            s = P[p][q] @ P[p][T].T
            for j, x in enumerate(q):              # a teacher does not read itself
                w = np.where(T == x)[0]
                if len(w):
                    s[j, w[0]] = -1
            res.append(vote(s, lab[ok][:, p]))
        dg = np.stack([r[0] for r in res], 1)
        sh = np.stack([r[1] for r in res], 1).min(1)
        lk = np.stack([r[2] for r in res], 1).min(1)
        mm = (dg[:, 0] * 10 + dg[:, 1]) * 60 + dg[:, 2] * 10 + dg[:, 3]
        for j, x in enumerate(q):
            if sh[j] >= SURE and lk[j] >= LIKE and mm[j] < 1440 and dg[j, 2] < 6:
                out[str(ids[x])] = int(mm[j])
    # teachers whose sure clock contradicts the moment their words were found at
    odd = []
    for i, n in enumerate(te):
        c = out.get(str(n))
        if c is None or rid[i] not in good:
            continue
        sure_te += 1
        near = min(abs(((c - int(x) + 720) % 1440) - 720) for x in (minute(st[i] + d[i] + a[i]), minute(st[i] + d[i] + b[i])))
        if near > 1:
            odd.append(n)
    json.dump({
        'note': 'The clock on the screenshots of the 2021 document: minutes since midnight (Prague) that the desktop\'s '
                'taskbar clock shows at the bottom right of a picture, read by tools/clock_read.py in the main repository '
                'and written only where the reading is sure. "start": seconds to add to a call recording\'s start in '
                'r/index.json, by the clocks on the pictures whose moment in it is known. Nothing else was read off a '
                'picture. Used by tools/sound_build.py to place pictures whose words were not found.',
        'built': datetime.date.today().isoformat(), 'at': out, 'start': good},
        open(os.path.join(arch, 'i/clock.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('document pictures: %d, of the desktop\'s size: %d' % (len(doc), len(ids)))
    print('teachers (placed by their words): %d; clock and moment agree for %.1f in 100' % (len(te), share * 100))
    print('recordings with a believed correction of their start: %d (%s)' % (len(good), ', '.join('%s %+d' % kv for kv in sorted(good.items()))))
    print('clocks read surely: %d of %d; among the teachers %d, of which %d contradict the moment their words were found at' % (len(out), len(ids), sure_te, len(odd)))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
