"""Pixel-art icon for chimepre (Vox AC30 diamond grill cloth + glowing 12AX7 chime sparkle)."""

from typing import Tuple

from PIL import ImageDraw
from pixel_icons import INK, BG, scale


def draw_art(d: ImageDraw.ImageDraw, box: Tuple[int, int, int, int], sc: float) -> None:
    x0, y0, x1, y1 = box
    w = max(1, x1 - x0)
    h = max(1, y1 - y0)
    lw = max(1, scale(1.4, sc))

    # Outer amp faceplate border
    d.rectangle([x0 + 1, y0 + 1, x1 - 1, y1 - 1], outline=INK, width=lw)

    # Iconic Vox AC30 diamond grill cloth lattice
    step = max(6, int(min(w, h) * 0.28))
    cx = (x0 + x1) // 2
    cy = (y0 + y1) // 2
    for dx in range(-step * 3, step * 4, step):
        # Diagonal /
        d.line([(cx + dx - h, y1 - 2), (cx + dx + h, y0 + 2)], fill=INK, width=1)
        # Diagonal \
        d.line([(cx + dx - h, y0 + 2), (cx + dx + h, y1 - 2)], fill=INK, width=1)

    # Crisp centered chime star/diamond badge cutting through the lattice
    r = max(5, int(min(w, h) * 0.24))
    diamond = [(cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)]
    d.polygon(diamond, fill=BG, outline=INK)
    # Inner sparkle cross
    sp = max(2, int(r * 0.55))
    d.line([(cx - sp, cy), (cx + sp, cy)], fill=INK, width=lw)
    d.line([(cx, cy - sp), (cx, cy + sp)], fill=INK, width=lw)
