"""Draws the app icons: a pyramid of four bars with the top one lit. Run: python3 scripts/make-icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw

INK, PAPER, NOW = "#16202E", "#EDF0F3", "#F0A81C"
OUT = Path(__file__).resolve().parent.parent / "public" / "icons"


def icon(size: int, scale: float) -> Image.Image:
    """`scale` is how much of the canvas the pyramid may use (smaller for maskable icons)."""
    s = size * 4  # draw large, then shrink, for smooth edges
    img = Image.new("RGB", (s, s), INK)
    d = ImageDraw.Draw(img)
    bars, gap = 4, 0.042 * s * scale
    h = 0.102 * s * scale
    total = bars * h + (bars - 1) * gap
    top = (s - total) / 2
    for i in range(bars):
        w = (0.19 + i * 0.157) * s * scale
        x = (s - w) / 2
        y = top + i * (h + gap)
        d.rounded_rectangle([x, y, x + w, y + h], radius=h * 0.3, fill=NOW if i == 0 else PAPER)
    return img.resize((size, size), Image.LANCZOS)


OUT.mkdir(parents=True, exist_ok=True)
icon(192, 1.0).save(OUT / "icon-192.png")
icon(512, 1.0).save(OUT / "icon-512.png")
icon(180, 1.0).save(OUT / "apple-touch-icon.png")
icon(512, 0.78).save(OUT / "icon-maskable-512.png")
print("icons written to", OUT)
