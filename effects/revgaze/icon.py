"""Pixel-art icon for revgaze (rising reverse-gate envelope + rewind chevron)."""

from typing import Tuple

from PIL import ImageDraw
from pixel_icons import INK, BG, scale


def draw_art(d: ImageDraw.ImageDraw, box: Tuple[int, int, int, int], sc: float) -> None:
    x0, y0, x1, y1 = box
    w = max(1, x1 - x0)
    h = max(1, y1 - y0)
    lw = max(1, scale(1.6, sc))

    # Top-left double rewind arrows (<<)
    ay = y0 + scale(7, sc)
    aw = max(4, scale(5.5, sc))
    ah = max(3, scale(4.5, sc))
    for i in range(2):
        ax = x0 + scale(3, sc) + i * (aw + scale(2, sc))
        d.polygon([(ax, ay), (ax + aw, ay - ah), (ax + aw, ay + ah)], fill=INK)

    # Exponentially rising Reverse Gate reflection bars cutting off sharply on the right
    by1 = y1 - scale(2, sc)
    bar_h = max(8, int(h * 0.62))
    heights = [0.10, 0.16, 0.25, 0.36, 0.50, 0.67, 0.84, 1.00]
    n = len(heights)
    step = max(2, w // n)
    bw = max(1, step - max(1, scale(1.5, sc)))
    for i, frac in enumerate(heights):
        bx0 = x0 + i * step + 1
        bx1 = min(x1 - 1, bx0 + bw)
        bh = max(2, int(round(bar_h * frac)))
        d.rectangle([bx0, by1 - bh, bx1, by1], fill=INK)

    # Sharp vertical gate cutoff line on the right edge
    gx = x1 - scale(1, sc)
    d.line([(gx, by1 - bar_h - scale(3, sc)), (gx, by1)], fill=INK, width=lw)
