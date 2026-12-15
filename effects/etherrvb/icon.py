"""Pixel-art icon for etherrvb (billowing ambient cloud + shimmer stars)."""

from typing import Tuple

from PIL import ImageDraw
from pixel_icons import INK, BG, scale


def draw_art(d: ImageDraw.ImageDraw, box: Tuple[int, int, int, int], sc: float) -> None:
    x0, y0, x1, y1 = box
    w = max(1, x1 - x0)
    h = max(1, y1 - y0)
    lw = max(1, scale(1.6, sc))

    # Three tiny shimmer stars above the cloud
    sp = max(2, scale(2.2, sc))
    stars = [
        (x0 + int(w * 0.22), y0 + scale(5, sc)),
        (x0 + int(w * 0.52), y0 + scale(3, sc)),
        (x0 + int(w * 0.80), y0 + scale(6, sc)),
    ]
    for sx, sy in stars:
        d.line([(sx - sp, sy), (sx + sp, sy)], fill=INK, width=1)
        d.line([(sx, sy - sp), (sx, sy + sp)], fill=INK, width=1)

    # Billowing puffy cloud silhouette in the lower two-thirds
    cy = y1 - int(h * 0.28)
    r_left = max(5, int(h * 0.24))
    r_mid = max(7, int(h * 0.34))
    r_right = max(5, int(h * 0.26))

    lx = x0 + int(w * 0.26)
    mx = x0 + int(w * 0.50)
    rx = x0 + int(w * 0.74)

    d.ellipse([lx - r_left, cy - r_left, lx + r_left, cy + r_left], fill=INK)
    d.ellipse([mx - r_mid, cy - r_mid - scale(2, sc), mx + r_mid, cy + r_mid - scale(2, sc)], fill=INK)
    d.ellipse([rx - r_right, cy - r_right, rx + r_right, cy + r_right], fill=INK)
    # Flat cloud base
    base_y = min(y1 - scale(2, sc), cy + r_left)
    d.rectangle([lx, cy - scale(2, sc), rx, base_y], fill=INK)

    # Inner cloud highlight cutout for crisp 1-bit readability
    d.arc([mx - r_mid + scale(3, sc), cy - r_mid + scale(1, sc), mx + r_mid - scale(3, sc), cy + r_mid - scale(5, sc)], start=200, end=330, fill=BG, width=lw)
