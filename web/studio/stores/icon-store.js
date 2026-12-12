/**
 * Studio 32x32 1-Bit OLED Icon Editor Store (`createIconStore`).
 */

import { batch, computed, readonly, signal } from '../../js/core/signals.js';
import {
  ICON_SIZE,
  applyIconShapeImmutable,
  clearBitmapImmutable,
  cloneBitmap,
  floodFillBitmapImmutable,
  invertBitmapImmutable,
  makeDefaultBitmap,
  setBitmapPixelImmutable,
} from '../core/icon-bitmap.js';

export const ICON_TOOLS = Object.freeze([
  { id: 'draw',   btnId: 'iconDrawBtn',   label: 'Draw' },
  { id: 'erase',  btnId: 'iconEraseBtn',  label: 'Erase' },
  { id: 'fill',   btnId: 'iconFillBtn',   label: 'Fill' },
  { id: 'square', btnId: 'iconSquareBtn', label: 'Sq' },
  { id: 'circle', btnId: 'iconCircleBtn', label: 'Cir' },
  { id: 'sine',   btnId: 'iconSineBtn',   label: 'Sine' },
  { id: 'sqwave', btnId: 'iconSqWaveBtn', label: 'SqW' },
]);

export function createIconStore(initial = {}) {
  const bitmap = signal(initial.bitmap ? cloneBitmap(initial.bitmap) : makeDefaultBitmap());
  const previewBitmap = signal(initial.previewBitmap ?? null);
  const undoStack = signal(Array.isArray(initial.undoStack) ? [...initial.undoStack] : []);
  const redoStack = signal(Array.isArray(initial.redoStack) ? [...initial.redoStack] : []);
  const tool = signal(initial.tool ?? 'draw');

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
    activeBitmap,
    canUndo,
    canRedo,

    // ---- Action Methods ----
    hydrateBitmap(bmp) {
      if (!Array.isArray(bmp) || bmp.length !== ICON_SIZE) return;
      batch(() => {
        bitmap.value = cloneBitmap(bmp);
        previewBitmap.value = null;
      });
    },

    loadEffectBitmap(bmp) {
      if (!Array.isArray(bmp) || bmp.length !== ICON_SIZE) return;
      batch(() => {
        bitmap.value = cloneBitmap(bmp);
        previewBitmap.value = null;
        undoStack.value = [];
        redoStack.value = [];
      });
    },

    setTool(nextTool) {
      tool.value = String(nextTool || 'draw');
    },

    pushUndo,

    drawPixel(x, y, val) {
      const nextBmp = setBitmapPixelImmutable(bitmap.peek(), x, y, val);
      if (nextBmp === bitmap.peek()) return;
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
      previewBitmap.value = applyIconShapeImmutable(bitmap.peek(), tool.peek(), start, end);
    },

    commitShape(start, end) {
      batch(() => {
        bitmap.value = applyIconShapeImmutable(bitmap.peek(), tool.peek(), start, end);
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
      if (!Array.isArray(bmp) || bmp.length !== ICON_SIZE) return;
      batch(() => {
        pushUndo();
        bitmap.value = cloneBitmap(bmp);
        previewBitmap.value = null;
      });
    },
  };
}
