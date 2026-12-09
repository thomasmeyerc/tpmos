"""Draws the app icons: white pyramid bars on the accent blue, lit from the top like an iOS icon.
The top bar is fully white, the ones below a touch softer. Run: python3 scripts/make-icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw

TOP, BOTTOM = (58, 154, 255), (10, 108, 240)  # the accent blue, lighter at the top
BAR, BAR_SOFT = (255, 255, 255), (232, 241, 255)
OUT = Path(__file__).resolve().parent.parent / "public" / "icons"


def icon(size: int, scale: float) -> Image.Image:
    """`scale` is how much of the canvas the pyramid may use (smaller for maskable icons)."""
    s = size * 4  # draw large, then shrink, for smooth edges
    img = Image.new("RGB", (s, s))
    d = ImageDraw.Draw(img)
    for y in range(s):
        t = y / (s - 1)
        d.line([(0, y), (s, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(TOP, BOTTOM)))
    bars, gap = 4, 0.042 * s * scale
    h = 0.102 * s * scale
    total = bars * h + (bars - 1) * gap
    top = (s - total) / 2
    for i in range(bars):
        w = (0.19 + i * 0.157) * s * scale
        x = (s - w) / 2
        y = top + i * (h + gap)
        d.rounded_rectangle([x, y, x + w, y + h], radius=h * 0.3, fill=BAR if i == 0 else BAR_SOFT)
    return img.resize((size, size), Image.LANCZOS)


OUT.mkdir(parents=True, exist_ok=True)
icon(192, 1.0).save(OUT / "icon-192.png")
icon(512, 1.0).save(OUT / "icon-512.png")
icon(180, 1.0).save(OUT / "apple-touch-icon.png")
icon(512, 0.78).save(OUT / "icon-maskable-512.png")
print("icons written to", OUT)
