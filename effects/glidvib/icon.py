"""Pixel-art icon for glidvib (warped vinyl record + Jazzmaster pitch-glide wave)."""

import math
from typing import Tuple

from PIL import ImageDraw
from pixel_icons import INK, BG, scale


def draw_art(d: ImageDraw.ImageDraw, box: Tuple[int, int, int, int], sc: float) -> None:
    x0, y0, x1, y1 = box
    w = max(1, x1 - x0)
    h = max(1, y1 - y0)
    lw = max(1, scale(1.6, sc))

    # Left-center tilted/warped vinyl disc (elliptical wobble)
    cx = x0 + int(w * 0.34)
    cy = (y0 + y1) // 2
    rx = max(7, int(w * 0.30))
    ry = max(7, int(h * 0.42))
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=INK, width=lw)
    rx2 = max(4, int(rx * 0.62))
    ry2 = max(4, int(ry * 0.62))
    d.ellipse([cx - rx2, cy - ry2, cx + rx2, cy + ry2], outline=INK, width=1)
    rc = max(2, scale(2.4, sc))
    d.ellipse([cx - rc, cy - rc, cx + rc, cy + rc], fill=INK)

    # Right half: smooth rising Jazzmaster pitch-vibrato sine wave
    wx0 = x0 + int(w * 0.54)
    wx1 = x1 - scale(2, sc)
    ww = max(6, wx1 - wx0)
    pts = []
    steps = max(10, ww)
    for i in range(steps + 1):
        t = i / steps
        x = wx0 + int(round(t * ww))
        amp = (h * 0.34) * (0.25 + 0.75 * t)  # VB-2 Rise envelope ramp!
        y = cy - int(round(amp * math.sin(t * 2.5 * math.pi)))
        pts.append((x, max(y0 + 1, min(y1 - 1, y))))
    d.line(pts, fill=INK, width=lw)
