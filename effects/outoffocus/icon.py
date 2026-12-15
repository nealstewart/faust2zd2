"""Pixel-art icon for outoffocus (OutOfFocus halo rings & dreampop starbloom)."""

from typing import Tuple

from PIL import ImageDraw
from pixel_icons import INK, BG, scale


def draw_art(d: ImageDraw.ImageDraw, box: Tuple[int, int, int, int], sc: float) -> None:
    x0, y0, x1, y1 = box
    w = max(1, x1 - x0)
    h = max(1, y1 - y0)
    cx = (x0 + x1) // 2
    cy = (y0 + y1) // 2
    lw = max(1, scale(1.6, sc))

    # Outer soft-focus halo ring (dotted/dashed feel via concentric ellipses)
    rx1 = max(6, int(w * 0.44))
    ry1 = max(6, int(h * 0.44))
    d.ellipse([cx - rx1, cy - ry1, cx + rx1, cy + ry1], outline=INK, width=lw)

    # Middle shimmering lens ring
    rx2 = max(4, int(w * 0.28))
    ry2 = max(4, int(h * 0.28))
    d.ellipse([cx - rx2, cy - ry2, cx + rx2, cy + ry2], outline=INK, width=lw)

    # Central glowing star-sparkle (+1 octave shimmer halo)
    arm_h = max(4, int(w * 0.20))
    arm_v = max(4, int(h * 0.22))
    d.line([(cx - arm_h, cy), (cx + arm_h, cy)], fill=INK, width=lw)
    d.line([(cx, cy - arm_v), (cx, cy + arm_v)], fill=INK, width=lw)

    r_core = max(2, scale(2.5, sc))
    d.ellipse([cx - r_core, cy - r_core, cx + r_core, cy + r_core], fill=INK)

    # Two tiny side shimmer sparkles
    sp = max(2, scale(2.0, sc))
    for sx, sy in [(x0 + scale(6, sc), y0 + scale(6, sc)), (x1 - scale(6, sc), y1 - scale(6, sc))]:
        d.line([(sx - sp, sy), (sx + sp, sy)], fill=INK, width=1)
        d.line([(sx, sy - sp), (sx, sy + sp)], fill=INK, width=1)
