"""Pixel-art icon for amnesiadly (Binson Echorec magnetic drum + 4 playback heads + BBD echo)."""

import math
from typing import Tuple

from PIL import ImageDraw
from pixel_icons import INK, BG, scale


def draw_art(d: ImageDraw.ImageDraw, box: Tuple[int, int, int, int], sc: float) -> None:
    x0, y0, x1, y1 = box
    w = max(1, x1 - x0)
    h = max(1, y1 - y0)
    lw = max(1, scale(1.6, sc))

    # Centered Binson Echorec magnetic drum wheel
    cx = (x0 + x1) // 2
    cy = (y0 + y1) // 2
    r = max(7, int(min(w, h) * 0.36))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=INK, width=lw)

    # Inner hub
    ri = max(3, int(r * 0.38))
    d.ellipse([cx - ri, cy - ri, cx + ri, cy + ri], fill=INK)

    # 4 Echorec playback heads around the perimeter (1:2:3:4)
    hr = max(2, scale(2.4, sc))
    for deg in (-135, -45, 45, 135):
        rad = math.radians(deg)
        hx = cx + int(round((r + scale(3.5, sc)) * math.cos(rad)))
        hy = cy + int(round((r + scale(3.5, sc)) * math.sin(rad)))
        d.rectangle([hx - hr, hy - hr, hx + hr, hy + hr], fill=INK)

    # Side echo arcs indicating BBD repeat cascade
    for side in (-1, 1):
        ax = cx + side * (r + scale(9, sc))
        if x0 + 2 <= ax <= x1 - 2:
            d.line([(ax, cy - scale(6, sc)), (ax, cy + scale(6, sc))], fill=INK, width=1)
