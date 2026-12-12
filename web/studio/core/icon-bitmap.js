/**
 * Pure immutable 32x32 1-bit OLED icon bitmap operations and stateless `<canvas>` draw functions.
 */

export const ICON_SIZE = 32;
export const ICON_SCALE = 10;

export function makeDefaultBitmap() {
  const bmp = Array.from({ length: ICON_SIZE }, () => Array(ICON_SIZE).fill(0));
  for (let i = 4; i < 28; i++) {
    bmp[4][i] = 1;
    bmp[27][i] = 1;
    bmp[i][4] = 1;
    bmp[i][27] = 1;
  }
  return bmp;
}

export function cloneBitmap(src) {
  return src.map((row) => row.slice());
}

function setPixelMut(bmp, x, y, val = 1) {
  if (x >= 0 && x < ICON_SIZE && y >= 0 && y < ICON_SIZE) {
    bmp[y][x] = val ? 1 : 0;
  }
}

function drawLineMut(bmp, x0, y0, x1, y1, val = 1) {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let cx = x0;
  let cy = y0;
  while (true) {
    setPixelMut(bmp, cx, cy, val);
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; cx += sx; }
    if (e2 < dx) { err += dx; cy += sy; }
  }
}

export function setBitmapPixelImmutable(src, x, y, val = 1) {
  if (x < 0 || x >= ICON_SIZE || y < 0 || y >= ICON_SIZE) return src;
  const bit = val ? 1 : 0;
  if (src[y][x] === bit) return src;
  const next = cloneBitmap(src);
  next[y][x] = bit;
  return next;
}

export function applyIconShapeImmutable(src, tool, start, end) {
  const next = cloneBitmap(src);
  const x0 = start.x;
  const y0 = start.y;
  const x1 = end.x;
  const y1 = end.y;

  if (tool === 'square') {
    const side = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    const ex = x0 + (x1 >= x0 ? 1 : -1) * side;
    const ey = y0 + (y1 >= y0 ? 1 : -1) * side;
    const minX = Math.min(x0, ex);
    const maxX = Math.max(x0, ex);
    const minY = Math.min(y0, ey);
    const maxY = Math.max(y0, ey);
    for (let x = minX; x <= maxX; x++) {
      setPixelMut(next, x, minY, 1);
      setPixelMut(next, x, maxY, 1);
    }
    for (let y = minY; y <= maxY; y++) {
      setPixelMut(next, minX, y, 1);
      setPixelMut(next, maxX, y, 1);
    }
  } else if (tool === 'circle') {
    const r = Math.round(Math.hypot(x1 - x0, y1 - y0));
    if (r <= 0) {
      setPixelMut(next, x0, y0, 1);
    } else {
      let x = r;
      let y = 0;
      let err = 1 - x;
      while (x >= y) {
        setPixelMut(next, x0 + x, y0 + y, 1);
        setPixelMut(next, x0 + y, y0 + x, 1);
        setPixelMut(next, x0 - y, y0 + x, 1);
        setPixelMut(next, x0 - x, y0 + y, 1);
        setPixelMut(next, x0 - x, y0 - y, 1);
        setPixelMut(next, x0 - y, y0 - x, 1);
        setPixelMut(next, x0 + y, y0 - x, 1);
        setPixelMut(next, x0 + x, y0 - y, 1);
        y++;
        if (err < 0) err += 2 * y + 1;
        else { x--; err += 2 * (y - x) + 1; }
      }
    }
  } else if (tool === 'sine') {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const span = Math.max(1, maxX - minX);
    const amp = Math.max(2, Math.abs(y1 - y0));
    const cycles = Math.max(1, Math.round(span / 12));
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
    const cycles = Math.max(1, Math.round(span / 12));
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
  if (startX < 0 || startX >= ICON_SIZE || startY < 0 || startY >= ICON_SIZE) return src;
  const next = cloneBitmap(src);
  const target = next[startY][startX];
  const replacement = target ? 0 : 1;
  const queue = [[startX, startY]];
  const visited = new Set([`${startX},${startY}`]);
  while (queue.length > 0) {
    const [x, y] = queue.shift();
    next[y][x] = replacement;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || nx >= ICON_SIZE || ny < 0 || ny >= ICON_SIZE) continue;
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

export function clearBitmapImmutable() {
  return Array.from({ length: ICON_SIZE }, () => Array(ICON_SIZE).fill(0));
}

export function drawIconEditorCanvas(canvas, { bitmap } = {}) {
  if (!canvas || !bitmap) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#080a0f';
  ctx.fillRect(0, 0, ICON_SIZE * ICON_SCALE, ICON_SIZE * ICON_SCALE);
  for (let y = 0; y < ICON_SIZE; y++) {
    for (let x = 0; x < ICON_SIZE; x++) {
      ctx.fillStyle = bitmap[y]?.[x] ? '#7ee2a8' : '#111622';
      ctx.fillRect(x * ICON_SCALE, y * ICON_SCALE, ICON_SCALE - 1, ICON_SCALE - 1);
    }
  }
}

export function drawIconPreviewCanvas(canvas, { bitmap } = {}) {
  if (!canvas || !bitmap) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#05070b';
  ctx.fillRect(0, 0, ICON_SIZE, ICON_SIZE);
  ctx.fillStyle = '#d9f5ff';
  for (let y = 0; y < ICON_SIZE; y++) {
    for (let x = 0; x < ICON_SIZE; x++) {
      if (bitmap[y]?.[x]) ctx.fillRect(x, y, 1, 1);
    }
  }
}
