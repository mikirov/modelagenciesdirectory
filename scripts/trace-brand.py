"""Derive the logo files and app icons from the MAD. brand sheet.

The lettering is traced from the sheet, not typed again, so the letter shapes
stay those of the artwork at every size. Only the straight gold rules are drawn.

Usage: pip install pillow numpy potracer
       python3 scripts/trace-brand.py <brand sheet, 1536 x 1024>
Needs Chrome for the PNG files: set CHROME to its path if it is not found.
"""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
import numpy as np
import potrace
from PIL import Image

root = Path(__file__).resolve().parent.parent
out = root / "public" / "brand"
sheet = Image.open(sys.argv[1]).convert("RGB")
assert sheet.size == (1536, 1024), "The positions below belong to the 1536 x 1024 sheet."

INK, IVORY, GOLD = "#0b0b0b", "#f6f3ed", "#b69a6a"
SCALE = 8


def trace(box, level):
    """SVG path data for the dark lettering inside a box, in units of 1/10 sheet pixel."""
    crop = sheet.crop(box).convert("L")
    grey = np.asarray(crop.resize((crop.width * SCALE, crop.height * SCALE), Image.LANCZOS)).astype(float)
    paper = np.median(grey)
    coverage = (paper - grey) / (paper - 8)
    # The tracer follows False values.
    plist = potrace.Bitmap(coverage <= level).trace(turdsize=60, alphamax=1.0, opttolerance=0.6)
    # `at` places the result: (x, y, zoom) in sheet pixels.
    def path(at=(0, 0, 1)):
        x0, y0, zoom = at
        p = lambda q: f"{(x0 + q.x / SCALE * zoom) * 10:.0f} {(y0 + q.y / SCALE * zoom) * 10:.0f}"
        d = []
        for curve in plist:
            d.append(f"M{p(curve.start_point)}")
            for s in curve.segments:
                d.append(f"L{p(s.c)}L{p(s.end_point)}" if s.is_corner else f"C{p(s.c1)} {p(s.c2)} {p(s.end_point)}")
            d.append("Z")
        return "".join(d)
    return path


def svg(width, height, letters, rules=(), ink=INK, extra=""):
    gold = "".join(f'<rect x="{x * 10:.0f}" y="{y * 10:.0f}" width="{w * 10:.0f}" height="{h * 10:.0f}"/>' for x, y, w, h in rules)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width * 10:.0f} {height * 10:.0f}" width="{width:.0f}" height="{height:.0f}">{extra}'
            f'<path class="ink" fill="{ink}" d="{letters}"/>' + (f'<g fill="{GOLD}">{gold}</g>' if gold else "") + "</svg>\n")


# Thin strokes are about one pixel wide on the sheet, and the small capitals hold even less ink, so the levels sit below one half.
X, Y = 94, 46
W, H = 480, 303
mark_box = (160, 44, 526, 162)
mark = trace(mark_box, 0.36)
words = trace((X, 176, X + W, 200), 0.3)
by = trace((310, 216, 354, 256), 0.36)
founder = trace((180, 258, 494, 322), 0.40)
management = trace((186, 330, 490, 350), 0.28)
lockup = mark((mark_box[0] - X, mark_box[1] - Y, 1)) + words((0, 176 - Y, 1)) + by((310 - X, 216 - Y, 1)) + founder((180 - X, 258 - Y, 1)) + management((186 - X, 330 - Y, 1))
lockup_rules = [(148 - X, 236.4 - Y, 150, 1.4), (365 - X, 236.4 - Y, 156, 1.4)]

# The wide version: the same large letters, and the sheet's own small lettering.
HX, HY = 80, 422
zoom = 193 / 360
wide_words = trace((322, 426, 538, 468), 0.28)
wide_by = trace((370, 474, 484, 500), 0.3)
wide = mark((82 - HX - 3.5 * zoom, 429 - HY - 4 * zoom, zoom)) + wide_words((322 - HX, 426 - HY, 1)) + wide_by((370 - HX, 474 - HY, 1))
wide_rules = [(298 - HX, 424 - HY, 1, 74), (326 - HX, 486 - HY, 39.5, 1), (491 - HX, 486 - HY, 40, 1)]

files = {}
for name, ink in (("ink", INK), ("ivory", IVORY)):
    files[f"lockup-{name}"] = svg(W, H, lockup, lockup_rules, ink)
    files[f"mark-{name}"] = svg(360, 112, mark((-3, -3, 1)), ink=ink)
    files[f"wide-{name}"] = svg(454, 78, wide, wide_rules, ink)
for name, text in files.items():
    (out / f"{name}.svg").write_text(text)

# "MAD." is unreadable in a browser tab, so the tab shows the M, in the colours of the device's theme.
m = trace((160, 44, 273, 162), 0.36)
theme = f"<style>.bg{{fill:{IVORY}}}.ink{{fill:{INK}}}@media(prefers-color-scheme:dark){{.bg{{fill:{INK}}}.ink{{fill:{IVORY}}}}}</style>"
tab = svg(160, 160, m((13.5, 12, 1.15)), extra=theme + '<rect class="bg" width="1600" height="1600" rx="340"/>')
(root / "app" / "icon.svg").write_text(tab)

chrome = os.environ.get("CHROME") or next(filter(None, map(shutil.which, ("google-chrome", "chromium", "chrome"))), "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")


def png(path, art, size, width, background="transparent"):
    """Draw one logo in the middle of a canvas."""
    with tempfile.TemporaryDirectory() as tmp:
        page = Path(tmp) / "page.html"
        page.write_text(f'<style>html,body{{margin:0;height:100%;background:{background}}}body{{display:grid;place-items:center}}svg{{width:{width}px;height:auto}}</style>{art}')
        subprocess.run([chrome, "--headless", "--no-sandbox", "--hide-scrollbars", "--default-background-color=00000000", f"--window-size={size[0]},{size[1]}", f"--screenshot={path}", page.as_uri()], check=True, capture_output=True)


png(out / "mark-ink.png", files["mark-ink"], (720, 224), 720)
png(out / "icon-512.png", files["mark-ink"], (512, 512), 390, IVORY)
png(root / "app" / "apple-icon.png", files["mark-ink"], (180, 180), 138, IVORY)
png(root / "public" / "brand" / "share.png", files["lockup-ink"], (1200, 630), 700, IVORY)
