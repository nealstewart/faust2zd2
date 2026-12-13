/**
 * Studio 32x32 1-Bit Pedal Icon Editor Store (`createIconStore`).
 */

import { batch, computed, readonly, signal } from '../../js/core/signals.js';
import {
  ICON_STAMPS,
  applyIconShapeImmutable,
  clearBitmapImmutable,
  cloneBitmap,
  drawLineBitmapImmutable,
  flipHorizontalBitmapImmutable,
  floodFillBitmapImmutable,
  invertBitmapImmutable,
  makeDefaultBitmap,
  makeStampBitmap,
  normalizeBitmap,
  nudgeBitmapImmutable,
  setBitmapPixelImmutable,
} from '../core/icon-bitmap.js';

export { ICON_STAMPS };

export const ICON_TOOLS = Object.freeze([
  { id: 'draw',   btnId: 'iconDrawBtn',   label: 'Pencil', group: 'draw' },
  { id: 'erase',  btnId: 'iconEraseBtn',  label: 'Eraser', group: 'draw' },
  { id: 'line',   btnId: 'iconLineBtn',   label: 'Line',   group: 'draw' },
  { id: 'square', btnId: 'iconSquareBtn', label: 'Rect',   group: 'draw' },
  { id: 'circle', btnId: 'iconCircleBtn', label: 'Circle', group: 'draw' },
  { id: 'fill',   btnId: 'iconFillBtn',   label: 'Fill',   group: 'draw' },
  { id: 'sine',   btnId: 'iconSineBtn',   label: 'Sine',   group: 'wave' },
  { id: 'sqwave', btnId: 'iconSqWaveBtn', label: 'Square', group: 'wave' },
]);

export function createIconStore(initial = {}) {
  const initBmp = initial.bitmap ? normalizeBitmap(initial.bitmap) : null;
  const bitmap = signal(initBmp || makeDefaultBitmap());
  const previewBitmap = signal(initial.previewBitmap ?? null);
  const undoStack = signal(Array.isArray(initial.undoStack) ? [...initial.undoStack] : []);
  const redoStack = signal(Array.isArray(initial.redoStack) ? [...initial.redoStack] : []);
  const tool = signal(initial.tool ?? 'draw');
  const mirrorX = signal(Boolean(initial.mirrorX ?? false));
  const hoverCell = signal(null);

  const activeBitmap = computed(() => previewBitmap.value || bitmap.value);
  const canUndo = computed(() => undoStack.value.length > 0);
  const canRedo = computed(() => redoStack.value.length > 0);

  function pushUndo() {
    batch(() => {
      undoStack.value = [...undoStack.peek(), cloneBitmap(bitmap.peek())].slice(-40);
      redoStack.value = [];
    });
  }

  return {
    bitmap: readonly(bitmap),
    previewBitmap: readonly(previewBitmap),
    undoStack: readonly(undoStack),
    redoStack: readonly(redoStack),
    tool: readonly(tool),
    mirrorX: readonly(mirrorX),
    hoverCell: readonly(hoverCell),
    activeBitmap,
    canUndo,
    canRedo,

    // ---- Action Methods ----
    hydrateBitmap(bmp) {
      const norm = normalizeBitmap(bmp);
      if (!norm) return;
      batch(() => {
        bitmap.value = norm;
        previewBitmap.value = null;
      });
    },

    loadEffectBitmap(bmp) {
      const norm = normalizeBitmap(bmp);
      if (!norm) return;
      batch(() => {
        bitmap.value = norm;
        previewBitmap.value = null;
        undoStack.value = [];
        redoStack.value = [];
      });
    },

    setTool(nextTool) {
      tool.value = String(nextTool || 'draw');
    },

    toggleMirrorX() {
      mirrorX.value = !mirrorX.peek();
    },

    setHoverCell(pt) {
      const cur = hoverCell.peek();
      if (!pt && !cur) return;
      if (pt && cur && pt.x === cur.x && pt.y === cur.y) return;
      hoverCell.value = pt ? { x: pt.x, y: pt.y } : null;
    },

    pushUndo,

    drawPixel(x, y, val) {
      const nextBmp = setBitmapPixelImmutable(bitmap.peek(), x, y, val, mirrorX.peek());
      if (nextBmp === bitmap.peek()) return;
      batch(() => {
        bitmap.value = nextBmp;
        previewBitmap.value = null;
      });
    },

    drawStroke(from, to, val) {
      const nextBmp = drawLineBitmapImmutable(
        bitmap.peek(),
        from.x,
        from.y,
        to.x,
        to.y,
        val,
        mirrorX.peek()
      );
      batch(() => {
        bitmap.value = nextBmp;
        previewBitmap.value = null;
      });
    },

    floodFill(x, y) {
      batch(() => {
        pushUndo();
        bitmap.value = floodFillBitmapImmutable(bitmap.peek(), x, y);
        previewBitmap.value = null;
      });
    },

    previewShape(start, end) {
      previewBitmap.value = applyIconShapeImmutable(
        bitmap.peek(),
        tool.peek(),
        start,
        end,
        mirrorX.peek()
      );
    },

    commitShape(start, end) {
      batch(() => {
        bitmap.value = applyIconShapeImmutable(
          bitmap.peek(),
          tool.peek(),
          start,
          end,
          mirrorX.peek()
        );
        previewBitmap.value = null;
      });
    },

    flipH() {
      batch(() => {
        pushUndo();
        bitmap.value = flipHorizontalBitmapImmutable(bitmap.peek());
        previewBitmap.value = null;
      });
    },

    nudge(dx, dy) {
      batch(() => {
        pushUndo();
        bitmap.value = nudgeBitmapImmutable(bitmap.peek(), dx, dy);
        previewBitmap.value = null;
      });
    },

    applyStamp(stampId) {
      batch(() => {
        pushUndo();
        bitmap.value = makeStampBitmap(stampId);
        previewBitmap.value = null;
      });
    },

    undo() {
      const curUndo = undoStack.peek();
      if (curUndo.length === 0) return;
      const prevBmp = curUndo[curUndo.length - 1];
      batch(() => {
        redoStack.value = [...redoStack.peek(), cloneBitmap(bitmap.peek())];
        undoStack.value = curUndo.slice(0, -1);
        bitmap.value = prevBmp;
        previewBitmap.value = null;
      });
    },

    redo() {
      const curRedo = redoStack.peek();
      if (curRedo.length === 0) return;
      const nextBmp = curRedo[curRedo.length - 1];
      batch(() => {
        undoStack.value = [...undoStack.peek(), cloneBitmap(bitmap.peek())];
        redoStack.value = curRedo.slice(0, -1);
        bitmap.value = nextBmp;
        previewBitmap.value = null;
      });
    },

    invert() {
      batch(() => {
        pushUndo();
        bitmap.value = invertBitmapImmutable(bitmap.peek());
        previewBitmap.value = null;
      });
    },

    clear() {
      batch(() => {
        pushUndo();
        bitmap.value = clearBitmapImmutable();
        previewBitmap.value = null;
      });
    },

    importBitmap(bmp) {
      const norm = normalizeBitmap(bmp);
      if (!norm) return;
      batch(() => {
        pushUndo();
        bitmap.value = norm;
        previewBitmap.value = null;
      });
    },
  };
}
