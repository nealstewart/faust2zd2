"""Pixel-art icon for lushphs (interlocking multi-notch phaser swirl / Bi-Phase waves)."""

import math
from typing import Tuple

from PIL import ImageDraw
from pixel_icons import INK, BG, scale


def draw_art(d: ImageDraw.ImageDraw, box: Tuple[int, int, int, int], sc: float) -> None:
    x0, y0, x1, y1 = box
    w = max(1, x1 - x0)
    h = max(1, y1 - y0)
    cy = (y0 + y1) // 2
    lw = max(1, scale(1.6, sc))

    # Two out-of-phase sweeping waves (L/R stereo Bi-Phase / 12-stage notches)
    pts1 = []
    pts2 = []
    steps = max(18, w)
    amp = h * 0.36
    for i in range(steps + 1):
        t = i / steps
        x = x0 + int(round(t * w))
        y_a = cy - int(round(amp * math.sin(t * 3.0 * math.pi)))
        y_b = cy - int(round(amp * math.sin(t * 3.0 * math.pi + math.pi)))
        pts1.append((x, max(y0 + 1, min(y1 - 1, y_a))))
        pts2.append((x, max(y0 + 1, min(y1 - 1, y_b))))

    d.line(pts1, fill=INK, width=lw)
    d.line(pts2, fill=INK, width=lw)

    # Mark the 3 phase-cancellation notch crossings with crisp dots
    r = max(2, scale(2.2, sc))
    for k in (1, 2):
        nx = x0 + int(round((k / 3.0) * w))
        d.ellipse([nx - r, cy - r, nx + r, cy + r], fill=INK)
