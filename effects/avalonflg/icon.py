"""Pixel-art icon for avalonflg (silvery Electric Mistress comb teeth + sweeping mist arc)."""

import math
from typing import Tuple

from PIL import ImageDraw
from pixel_icons import INK, BG, scale


def draw_art(d: ImageDraw.ImageDraw, box: Tuple[int, int, int, int], sc: float) -> None:
    x0, y0, x1, y1 = box
    w = max(1, x1 - x0)
    h = max(1, y1 - y0)
    lw = max(1, scale(1.6, sc))

    # Sweeping silvery flanger mist arc across the top
    pts = []
    steps = max(16, w)
    y_top = y0 + scale(3, sc)
    arc_h = max(6, int(h * 0.34))
    for i in range(steps + 1):
        t = i / steps
        x = x0 + int(round(t * w))
        y = y_top + int(round(arc_h * (0.5 - 0.5 * math.cos(t * 2.0 * math.pi))))
        pts.append((x, y))
    d.line(pts, fill=INK, width=lw)

    # Electric Mistress resonant comb-filter peaks rising from the bottom
    by1 = y1 - scale(2, sc)
    comb_h = max(8, int(h * 0.54))
    n_teeth = 7
    step = max(3, w // n_teeth)
    for i in range(n_teeth):
        tx = x0 + scale(3, sc) + i * step
        if tx >= x1 - 1:
            break
        # Gently tapered comb tooth heights
        frac = 0.55 + 0.45 * math.sin((i + 0.5) / n_teeth * math.pi)
        th = max(4, int(round(comb_h * frac)))
        d.line([(tx, by1 - th), (tx, by1)], fill=INK, width=lw)
        # Tiny highlight cap
        d.rectangle([tx - 1, by1 - th - 1, tx + 1, by1 - th + 1], fill=INK)

    # Baseline connecting the comb
    d.line([(x0 + 1, by1), (x1 - 1, by1)], fill=INK, width=lw)
