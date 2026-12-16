"""Derive transparent logo files from the supplied MAD. master artwork.

Nothing is redrawn. Each pixel's ink coverage is measured against the artwork's
own background, then written as transparency, so letterforms stay identical.

Usage: python3 scripts/extract-brand.py <MAD_Brand_Assets_Exact folder>
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / "public" / "brand"
out.mkdir(parents=True, exist_ok=True)

INK = np.array([17, 16, 15], float)
IVORY = np.array([246, 242, 235], float)
GOLD = np.array([180, 154, 112], float)

im = np.asarray(Image.open(src / "png" / "mad_master_centered.png").convert("RGB")).astype(float)
bg = np.median(im.reshape(-1, 3), axis=0)
lum = im.mean(axis=2)
alpha = np.clip((bg.mean() - 4 - lum) / (bg.mean() - 4 - INK.mean()), 0, 1)

# The two gold rules are the only coloured element: find them by position
# (the rows just above "by") and saturation, and keep their own colour.
sat = im.max(axis=2) - im.min(axis=2)
rule = np.zeros(lum.shape, bool)
rule[755:780, :] = True
rule[:, 800:1000] = False
gold_mask = rule & (sat > 30)
alpha = np.where(gold_mask, np.clip((bg.mean() - 4 - lum) / (bg.mean() - 4 - GOLD.mean()), 0, 1), alpha)

def save(name, ink, box, height=None):
    rgb = np.where(gold_mask[..., None], GOLD, ink)
    rgba = np.dstack([rgb, alpha * 255]).round().astype(np.uint8)
    x0, y0, x1, y1 = box
    img = Image.fromarray(rgba[y0:y1, x0:x1], "RGBA")
    if height:
        img = img.resize((round(img.width * height / img.height), height), Image.LANCZOS)
    img.save(out / name)
    # Same pixels, lossless, about half the size. Email keeps the PNG.
    img.save(out / name.replace(".png", ".webp"), lossless=True, quality=100, method=6)
    print(name, img.size)

ys, xs = np.where(alpha > 0.05)
full = (xs.min() - 2, ys.min() - 2, xs.max() + 3, ys.max() + 3)
mark = (480, 232, 1313, 470)
save("lockup-ink.png", INK, full)
save("lockup-ivory.png", IVORY, full)
save("mark-ink.png", INK, mark)
save("mark-ivory.png", IVORY, mark)

# Browser icons. "MAD." is unreadable at 16-32 px, so the tab icon is the M alone.
save("m-ink.png", INK, (480, 232, 742, 470))
def icon(path, size, pad, src_name="mark-ink.png"):
    m = Image.open(out / src_name)
    w = round(size * (1 - 2 * pad)); h = round(m.height * w / m.width)
    canvas = Image.new("RGBA", (size, size), tuple(int(v) for v in IVORY) + (255,))
    m = m.resize((w, h), Image.LANCZOS)
    canvas.alpha_composite(m, ((size - w) // 2, (size - h) // 2))
    canvas.convert("RGB").save(path)
app = out.parent.parent / "app"
icon(app / "icon.png", 192, 0.14, "m-ink.png")
(out / "m-ink.png").unlink()
(out / "m-ink.webp").unlink()
icon(app / "apple-icon.png", 180, 0.12)
icon(out / "icon-512.png", 512, 0.12)
Image.open(src / "png" / "mad_og_image.png").convert("RGB").save(app.parent / "public" / "brand" / "share.png", optimize=False)
