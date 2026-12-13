/**
 * Pure immutable 48x32 1-bit icon bitmap operations, starter stamps,
 * and stateless `<canvas>` draw functions (editor grid + Zoom 72x97 LCD stompbox preview).
 *
 * 48x32 (3:2 landscape) matches the Zoom MS-70CDR+ safe artwork box (57x39 px inside 72x97)
 * below the OS-rendered 4-knob zone and title band.
 */

export const ICON_WIDTH = 48;
export const ICON_HEIGHT = 32;
export const ICON_SIZE = ICON_HEIGHT; // legacy alias
export const ICON_SCALE = 8;

export function clearBitmapImmutable() {
  return Array.from({ length: ICON_HEIGHT }, () => Array(ICON_WIDTH).fill(0));
}

export function cloneBitmap(src) {
  return src.map((row) => row.slice());
}

/**
 * Normalize a 48x32 (or legacy 32x32) 2D bitmap into a clean 48x32 bitmap (centering 32x32).
 */
export function normalizeBitmap(src) {
  if (!Array.isArray(src) || src.length === 0) return null;
  const h = src.length;
  const w = Array.isArray(src[0]) ? src[0].length : 0;
  if (h === ICON_HEIGHT && w === ICON_WIDTH) return cloneBitmap(src);
  if (h === ICON_HEIGHT && w === 32) {
    const out = clearBitmapImmutable();
    const ox = Math.floor((ICON_WIDTH - w) / 2);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        out[y][ox + x] = src[y]?.[x] ? 1 : 0;
      }
    }
    return out;
  }
  return null;
}

export function makeDefaultBitmap() {
  return makeStampBitmap('reverb');
}

function setPixelMut(bmp, x, y, val = 1, mirrorX = false) {
  const bit = val ? 1 : 0;
  if (x >= 0 && x < ICON_WIDTH && y >= 0 && y < ICON_HEIGHT) {
    bmp[y][x] = bit;
    if (mirrorX) {
      const mx = ICON_WIDTH - 1 - x;
      if (mx >= 0 && mx < ICON_WIDTH) bmp[y][mx] = bit;
    }
  }
}

function drawLineMut(bmp, x0, y0, x1, y1, val = 1, mirrorX = false) {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let cx = x0;
  let cy = y0;
  while (true) {
    setPixelMut(bmp, cx, cy, val, mirrorX);
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; cx += sx; }
    if (e2 < dx) { err += dx; cy += sy; }
  }
}

function drawCircleMut(bmp, cx, cy, r, val = 1) {
  if (r <= 0) {
    setPixelMut(bmp, cx, cy, val);
    return;
  }
  let x = r;
  let y = 0;
  let err = 1 - x;
  while (x >= y) {
    setPixelMut(bmp, cx + x, cy + y, val);
    setPixelMut(bmp, cx + y, cy + x, val);
    setPixelMut(bmp, cx - y, cy + x, val);
    setPixelMut(bmp, cx - x, cy + y, val);
    setPixelMut(bmp, cx - x, cy - y, val);
    setPixelMut(bmp, cx - y, cy - x, val);
    setPixelMut(bmp, cx + y, cy - x, val);
    setPixelMut(bmp, cx + x, cy - y, val);
    y++;
    if (err < 0) err += 2 * y + 1;
    else { x--; err += 2 * (y - x) + 1; }
  }
}

function fillCircleMut(bmp, cx, cy, r, val = 1) {
  const r2 = r * r;
  const ri = Math.ceil(r);
  for (let dy = -ri; dy <= ri; dy++) {
    for (let dx = -ri; dx <= ri; dx++) {
      if (dx * dx + dy * dy <= r2) {
        setPixelMut(bmp, Math.round(cx + dx), Math.round(cy + dy), val);
      }
    }
  }
}

export function setBitmapPixelImmutable(src, x, y, val = 1, mirrorX = false) {
  if (x < 0 || x >= ICON_WIDTH || y < 0 || y >= ICON_HEIGHT) return src;
  const bit = val ? 1 : 0;
  const mx = ICON_WIDTH - 1 - x;
  if (src[y][x] === bit && (!mirrorX || src[y][mx] === bit)) return src;
  const next = cloneBitmap(src);
  setPixelMut(next, x, y, bit, mirrorX);
  return next;
}

export function drawLineBitmapImmutable(src, x0, y0, x1, y1, val = 1, mirrorX = false) {
  const next = cloneBitmap(src);
  drawLineMut(next, x0, y0, x1, y1, val, mirrorX);
  return next;
}

export function applyIconShapeImmutable(src, tool, start, end, mirrorX = false) {
  const next = cloneBitmap(src);
  const x0 = start.x;
  const y0 = start.y;
  const x1 = end.x;
  const y1 = end.y;

  if (tool === 'line') {
    drawLineMut(next, x0, y0, x1, y1, 1, mirrorX);
  } else if (tool === 'square') {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    for (let x = minX; x <= maxX; x++) {
      setPixelMut(next, x, minY, 1, mirrorX);
      setPixelMut(next, x, maxY, 1, mirrorX);
    }
    for (let y = minY; y <= maxY; y++) {
      setPixelMut(next, minX, y, 1, mirrorX);
      setPixelMut(next, maxX, y, 1, mirrorX);
    }
  } else if (tool === 'circle') {
    const r = Math.round(Math.hypot(x1 - x0, y1 - y0));
    drawCircleMut(next, x0, y0, r, 1);
  } else if (tool === 'sine') {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const span = Math.max(1, maxX - minX);
    const amp = Math.max(2, Math.abs(y1 - y0));
    const cycles = Math.max(1, Math.round(span / 16));
    let prevY = null;
    for (let x = minX; x <= maxX; x++) {
      const t = (x - minX) / span;
      const y = Math.round(y0 - Math.sin(t * cycles * Math.PI * 2) * amp);
      if (prevY !== null && Math.abs(y - prevY) > 1) drawLineMut(next, x - 1, prevY, x, y, 1);
      else setPixelMut(next, x, y, 1);
      prevY = y;
    }
  } else if (tool === 'sqwave') {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const span = Math.max(1, maxX - minX);
    const amp = Math.max(2, Math.abs(y1 - y0));
    const cycles = Math.max(1, Math.round(span / 16));
    let prevY = null;
    for (let x = minX; x <= maxX; x++) {
      const t = (x - minX) / span;
      const y = (t * cycles) % 1 < 0.5 ? y0 - amp : y0 + amp;
      if (prevY !== null && prevY !== y) drawLineMut(next, x, prevY, x, y, 1);
      setPixelMut(next, x, y, 1);
      prevY = y;
    }
  }
  return next;
}

export function floodFillBitmapImmutable(src, startX, startY) {
  if (startX < 0 || startX >= ICON_WIDTH || startY < 0 || startY >= ICON_HEIGHT) return src;
  const next = cloneBitmap(src);
  const target = next[startY][startX];
  const replacement = target ? 0 : 1;
  const queue = [[startX, startY]];
  const visited = new Set([`${startX},${startY}`]);
  while (queue.length > 0) {
    const [x, y] = queue.shift();
    next[y][x] = replacement;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || nx >= ICON_WIDTH || ny < 0 || ny >= ICON_HEIGHT) continue;
      const key = `${nx},${ny}`;
      if (!visited.has(key) && next[ny][nx] === target) {
        visited.add(key);
        queue.push([nx, ny]);
      }
    }
  }
  return next;
}

export function invertBitmapImmutable(src) {
  return src.map((row) => row.map((v) => (v ? 0 : 1)));
}

export function flipHorizontalBitmapImmutable(src) {
  return src.map((row) => row.slice().reverse());
}

export function nudgeBitmapImmutable(src, dx, dy) {
  const next = clearBitmapImmutable();
  for (let y = 0; y < ICON_HEIGHT; y++) {
    for (let x = 0; x < ICON_WIDTH; x++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && nx < ICON_WIDTH && ny >= 0 && ny < ICON_HEIGHT) {
        next[ny][nx] = src[y][x];
      }
    }
  }
  return next;
}

export const ICON_STAMPS = Object.freeze([
  { id: 'reverb', label: 'Reverb' },
  { id: 'delay',  label: 'Delay' },
  { id: 'drive',  label: 'Drive' },
  { id: 'filter', label: 'Filter' },
  { id: 'mod',    label: 'Mod' },
]);

export function makeStampBitmap(stampId) {
  const bmp = clearBitmapImmutable();
  if (stampId === 'reverb') {
    // Exact 45-degree perspective reverb chamber + symmetric ((▪)) acoustic waves
    const ox0 = 4, oy0 = 3, ox1 = 43, oy1 = 28;
    const step = 7;
    const ix0 = ox0 + step, iy0 = oy0 + step, ix1 = ox1 - step, iy1 = oy1 - step;

    drawLineMut(bmp, ox0, oy0, ox1, oy0, 1);
    drawLineMut(bmp, ox0, oy1, ox1, oy1, 1);
    drawLineMut(bmp, ox0, oy0, ox0, oy1, 1);
    drawLineMut(bmp, ox1, oy0, ox1, oy1, 1);

    drawLineMut(bmp, ox0, oy0, ix0, iy0, 1);
    drawLineMut(bmp, ox1, oy0, ix1, iy0, 1);
    drawLineMut(bmp, ox0, oy1, ix0, iy1, 1);
    drawLineMut(bmp, ox1, oy1, ix1, iy1, 1);

    drawLineMut(bmp, ix0, iy0, ix1, iy0, 1);
    drawLineMut(bmp, ix0, iy1, ix1, iy1, 1);
    drawLineMut(bmp, ix0, iy0, ix0, iy1, 1);
    drawLineMut(bmp, ix1, iy0, ix1, iy1, 1);

    for (const dy of [15, 16]) {
      for (const dx of [23, 24]) {
        setPixelMut(bmp, dx, dy, 1);
      }
    }
    for (const off of [4, 8]) {
      const h = off === 4 ? 2 : 3;
      for (let dy = -h; dy <= h; dy++) {
        const curve = Math.abs(dy) === h ? 1 : 0;
        const yy = dy < 0 ? 15 + dy : 16 + dy;
        setPixelMut(bmp, 23 - off + curve, yy, 1);
        setPixelMut(bmp, 24 + off - curve, yy, 1);
      }
      setPixelMut(bmp, 23 - off, 15, 1);
      setPixelMut(bmp, 23 - off, 16, 1);
      setPixelMut(bmp, 24 + off, 15, 1);
      setPixelMut(bmp, 24 + off, 16, 1);
    }
  } else if (stampId === 'delay') {
    // Single-trace oscilloscope waveform with decaying delay echo bursts
    const mid = 16;
    const bursts = [
      [5, 10, 12.5, 2.0],
      [19, 9, 7.8, 2.0],
      [32, 8, 4.4, 1.5],
      [42, 3, 2.0, 1.0],
    ];
    const pts = [[2, mid]];
    for (const [x0, bw, amp, cyc] of bursts) {
      pts.push([x0, mid]);
      for (let i = 1; i < bw; i++) {
        const t = i / bw;
        const env = Math.sin(Math.PI * Math.pow(t, 0.65)) * Math.exp(-1.15 * t);
        const val = (Math.sin(t * cyc * 2 * Math.PI) * env) / 0.62;
        const clamped = Math.max(-1, Math.min(1, val));
        pts.push([x0 + i, Math.round(mid - clamped * amp)]);
      }
      pts.push([x0 + bw, mid]);
    }
    pts.push([46, mid]);
    for (let i = 0; i < pts.length - 1; i++) {
      drawLineMut(bmp, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 1);
    }
  } else if (stampId === 'drive') {
    // Bold 2px tanh soft-clipped sine wave with symmetric dotted clipping rails
    for (let x = 3; x <= 44; x += 3) {
      setPixelMut(bmp, x, 4, 1);
      setPixelMut(bmp, x, 27, 1);
    }
    const mid = 15.0;
    const amp = 9.0;
    const drive = 3.4;
    const norm = Math.tanh(drive);
    const pts = [];
    for (let x = 4; x <= 43; x++) {
      const t = (x - 4) / 39.0;
      const s = Math.sin(t * 1.5 * 2.0 * Math.PI);
      const y = Math.round(mid - (Math.tanh(drive * s) / norm) * amp);
      pts.push([x, y]);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      drawLineMut(bmp, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 1);
      drawLineMut(bmp, pts[i][0], pts[i][1] + 1, pts[i + 1][0], pts[i + 1][1] + 1, 1);
    }
  } else if (stampId === 'filter') {
    // Wide resonant low-pass filter frequency-response curve
    drawLineMut(bmp, 4, 26, 43, 26, 1);
    drawLineMut(bmp, 4, 16, 20, 16, 1);
    drawLineMut(bmp, 4, 17, 20, 17, 1);
    drawLineMut(bmp, 20, 16, 25, 6, 1);
    drawLineMut(bmp, 20, 17, 25, 7, 1);
    drawLineMut(bmp, 25, 6, 31, 18, 1);
    drawLineMut(bmp, 25, 7, 31, 19, 1);
    drawLineMut(bmp, 31, 18, 42, 25, 1);
  } else if (stampId === 'mod') {
    // Adapted from effects/tzflng/icon.py: through-zero dashed centerline + 2px primary & 1px opposing waves
    const x0 = 3;
    const x1 = 44;
    const cy = 16;
    const amp = 10.5;
    for (let x = x0; x <= x1; x += 4) {
      setPixelMut(bmp, x, cy, 1);
      if (x + 1 <= x1) setPixelMut(bmp, x + 1, cy, 1);
    }
    const pts1 = [];
    const pts2 = [];
    for (let x = x0; x <= x1; x++) {
      const t = (x - x0) / (x1 - x0);
      const yA = cy - Math.round(Math.sin(t * Math.PI * 3.0) * amp);
      const yB = cy + Math.round(Math.sin(t * Math.PI * 3.0 + 0.9) * amp * 0.72);
      pts1.push([x, yA]);
      pts2.push([x, yB]);
    }
    for (let i = 0; i < pts1.length - 1; i++) {
      drawLineMut(bmp, pts1[i][0], pts1[i][1], pts1[i + 1][0], pts1[i + 1][1], 1);
      drawLineMut(bmp, pts1[i][0], pts1[i][1] + 1, pts1[i + 1][0], pts1[i + 1][1] + 1, 1);
      drawLineMut(bmp, pts2[i][0], pts2[i][1], pts2[i + 1][0], pts2[i + 1][1], 1);
    }
  } else {
    for (let x = 5; x < 43; x++) {
      bmp[4][x] = 1;
      bmp[27][x] = 1;
    }
    for (let y = 4; y < 28; y++) {
      bmp[y][5] = 1;
      bmp[y][42] = 1;
    }
  }
  return bmp;
}

export function drawIconEditorCanvas(canvas, { bitmap, hover = null, mirrorX = false } = {}) {
  if (!canvas || !bitmap) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const totalW = ICON_WIDTH * ICON_SCALE;
  const totalH = ICON_HEIGHT * ICON_SCALE;

  // Crisp Zoom-inspired light-LCD paper grid with dark ink pixels
  ctx.fillStyle = '#c8d6df';
  ctx.fillRect(0, 0, totalW, totalH);

  for (let y = 0; y < ICON_HEIGHT; y++) {
    for (let x = 0; x < ICON_WIDTH; x++) {
      ctx.fillStyle = bitmap[y]?.[x] ? '#0f1722' : '#edf4f9';
      ctx.fillRect(x * ICON_SCALE, y * ICON_SCALE, ICON_SCALE - 1, ICON_SCALE - 1);
    }
  }

  // Subtle center crosshair guides (x=24, y=16)
  const midX = (ICON_WIDTH / 2) * ICON_SCALE - 0.5;
  const midY = (ICON_HEIGHT / 2) * ICON_SCALE - 0.5;
  ctx.strokeStyle = mirrorX ? 'rgba(18, 137, 196, 0.7)' : 'rgba(18, 137, 196, 0.25)';
  ctx.lineWidth = mirrorX ? 1.5 : 1;
  ctx.beginPath();
  ctx.moveTo(midX, 0);
  ctx.lineTo(midX, totalH);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(18, 137, 196, 0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, midY);
  ctx.lineTo(totalW, midY);
  ctx.stroke();

  // Hover cursor reticle
  if (hover && hover.x >= 0 && hover.x < ICON_WIDTH && hover.y >= 0 && hover.y < ICON_HEIGHT) {
    ctx.strokeStyle = '#1289c4';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(hover.x * ICON_SCALE + 0.5, hover.y * ICON_SCALE + 0.5, ICON_SCALE - 2, ICON_SCALE - 2);
    if (mirrorX) {
      const mx = ICON_WIDTH - 1 - hover.x;
      ctx.strokeStyle = 'rgba(18, 137, 196, 0.55)';
      ctx.strokeRect(mx * ICON_SCALE + 0.5, hover.y * ICON_SCALE + 0.5, ICON_SCALE - 2, ICON_SCALE - 2);
    }
  }
}

export function drawIconPreviewCanvas(canvas, { bitmap } = {}) {
  if (!canvas || !bitmap) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const h = bitmap.length;
  const w = bitmap[0]?.length || ICON_WIDTH;
  ctx.fillStyle = '#edf4f9';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#0f1722';
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (bitmap[y]?.[x]) ctx.fillRect(x, y, 1, 1);
    }
  }
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Draw a true-to-hardware Zoom MS-70CDR+ 72x97 1-bit LCD stompbox tile preview,
 * matching `zoom_faust_fx/pixel_icons.py` (`draw_chassis`):
 *   - Top (y=2..35): OS-rendered 4 knobs + LED zone (shown ghosted so safe area is clear)
 *   - Middle (y=36..50): Effect display title below the OS knobs
 *   - Bottom (x=7..64, y=51..90): Safe 57x39 artwork box containing the 48x32 1-bit icon
 */
export function drawStompboxTilePreview(canvas, { bitmap, label = 'EFFECT' } = {}) {
  if (!canvas || !bitmap) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const sc = w / 72;
  const scY = h / 97;

  ctx.fillStyle = '#f4f8fb';
  ctx.fillRect(0, 0, w, h);

  const pad = Math.max(1, Math.round(2 * sc));
  const x0 = pad;
  const y0 = pad;
  const bw = w - 1 - pad * 2;
  const bh = h - 1 - pad * 2;
  ctx.strokeStyle = '#0f1722';
  ctx.lineWidth = Math.max(1, Math.round(1.5 * sc));
  drawRoundedRectPath(ctx, x0 + 0.5, y0 + 0.5, bw, bh, Math.max(3, Math.round(4 * sc)));
  ctx.stroke();

  // Ghosted OS-rendered 4-knob overlay zone (top y0..y0+33) — preview guide only
  ctx.save();
  ctx.fillStyle = 'rgba(18, 137, 196, 0.08)';
  ctx.fillRect(x0 + 2, y0 + 2, bw - 3, Math.round(33 * scY));
  ctx.strokeStyle = 'rgba(54, 86, 117, 0.35)';
  ctx.lineWidth = 1;
  const knobPositions = [
    [16, 12], [56, 12],
    [16, 26], [56, 26],
  ];
  for (const [kx, ky] of knobPositions) {
    ctx.beginPath();
    ctx.arc(Math.round(kx * sc), Math.round(ky * scY), Math.round(5.5 * sc), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(220, 38, 38, 0.35)';
  ctx.beginPath();
  ctx.arc(Math.round(36 * sc), Math.round(10 * scY), Math.round(2 * sc), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Middle title band (safely below OS knobs)
  ctx.fillStyle = '#0f1722';
  ctx.font = `bold ${Math.max(8, Math.round(9 * sc))}px monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cleanLabel = String(label || 'EFFECT').toUpperCase().slice(0, 9);
  ctx.fillText(cleanLabel, w / 2, Math.round((y0 + 42) * scY));

  // Bottom safe artwork box (57x39 on 72x97) containing the 48x32 artwork
  const ax0 = x0 + Math.round(5 * sc);
  const ay0 = y0 + Math.round(49 * scY);
  const ax1 = w - 1 - pad - Math.round(5 * sc);
  const ay1 = h - 1 - pad - Math.round(4 * scY);
  const boxW = ax1 - ax0;
  const boxH = ay1 - ay0;

  const bmpH = bitmap.length;
  const bmpW = bitmap[0]?.length || ICON_WIDTH;
  const ox = ax0 + Math.floor((boxW - bmpW) / 2);
  const oy = ay0 + Math.floor((boxH - bmpH) / 2);
  ctx.fillStyle = '#0f1722';
  for (let y = 0; y < bmpH; y++) {
    for (let x = 0; x < bmpW; x++) {
      if (bitmap[y]?.[x]) ctx.fillRect(ox + x, oy + y, 1, 1);
    }
  }
}
