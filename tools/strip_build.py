#!/usr/bin/env python3
"""data/weather-2021-strip.png: the colours of the strip above the stage, one pixel for each picture of the 2021 document.

    python3 tools/strip_build.py            # writes data/weather-2021-strip.png
    python3 tools/strip_build.py --check    # says whether the file on disk is what this would write; exits 1 if not

data/weather-2021.png is the document reduced to colour: 96 fields across and 62 down, each 16 x 9 pixels, one for each
pasted picture in its order. The page draws the strip of pictures above the stage from the colour of each field. Until
23 December 2026 it fetched the whole picture (885 kB) at every first visit and reduced it in the browser to 96 x 62; this
file is that reduction made once (about 15 kB): each pixel is the plain average of one field. The page asks for this file
and falls back to the large picture where a copy of the work does not hold it.

The large picture was made once, in November 2026, and does not change; run this again only if it ever does. Nothing but
Python's own library is needed."""
import os, struct, sys, zlib

COLS, ROWS = 96, 62
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC, OUT = os.path.join(ROOT, "data", "weather-2021.png"), os.path.join(ROOT, "data", "weather-2021-strip.png")
NOTE = "AIgorithmic Butterfly Effect: data/weather-2021.png, each field as one pixel (tools/strip_build.py)"


def read_rgb(data):
    """An 8-bit RGB PNG without interlace, as rows of bytes."""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    raw, head, i = b"", None, 8
    while i < len(data):
        n, kind = struct.unpack(">I4s", data[i:i + 8])
        body = data[i + 8:i + 8 + n]
        if kind == b"IHDR": head = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT": raw += body
        i += 12 + n
    w, h, depth, colour, _, _, lace = head
    if (depth, colour, lace) != (8, 2, 0):
        raise ValueError("data/weather-2021.png must be 8-bit RGB, not interlaced")
    raw, rows, prev, n = zlib.decompress(raw), [], bytearray(w * 3), w * 3
    for y in range(h):
        f, row = raw[y * (n + 1)], bytearray(raw[y * (n + 1) + 1:(y + 1) * (n + 1)])
        if f == 1:
            for i in range(3, n): row[i] = row[i] + row[i - 3] & 255
        elif f == 2:
            for i in range(n): row[i] = row[i] + prev[i] & 255
        elif f == 3:
            for i in range(n): row[i] = row[i] + ((row[i - 3] if i >= 3 else 0) + prev[i] >> 1) & 255
        elif f == 4:
            for i in range(n):
                a = row[i - 3] if i >= 3 else 0; b = prev[i]; c = prev[i - 3] if i >= 3 else 0
                p = a + b - c; pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                row[i] = row[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c) & 255
        rows.append(row); prev = row
    return w, h, rows


def build():
    w, h, rows = read_rgb(open(SRC, "rb").read())
    if w % COLS or h % ROWS:
        raise ValueError("data/weather-2021.png is %d x %d: not %d x %d whole fields" % (w, h, COLS, ROWS))
    fw, fh, px = w // COLS, h // ROWS, bytearray()
    for r in range(ROWS):
        px.append(0)  # every row unfiltered
        for c in range(COLS):
            for k in range(3):
                s = sum(rows[y][(c * fw + x) * 3 + k] for y in range(r * fh, (r + 1) * fh) for x in range(fw))
                px.append((2 * s + fw * fh) // (2 * fw * fh))  # the average, rounded
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", COLS, ROWS, 8, 2, 0, 0, 0))
            + chunk(b"tEXt", b"abe\x00" + NOTE.encode()) + chunk(b"IDAT", zlib.compress(bytes(px), 9)) + chunk(b"IEND", b""))


if __name__ == "__main__":
    png = build()
    if "--check" in sys.argv:
        same = os.path.exists(OUT) and open(OUT, "rb").read() == png
        print("data/weather-2021-strip.png is %s" % ("what tools/strip_build.py writes" if same else "NOT what tools/strip_build.py writes: run it"))
        sys.exit(0 if same else 1)
    with open(OUT, "wb") as f:
        f.write(png)
    print("data/weather-2021-strip.png: %d x %d, %d bytes (the large picture is %d bytes)" % (COLS, ROWS, len(png), os.path.getsize(SRC)))
