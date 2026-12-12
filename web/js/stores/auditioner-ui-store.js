/**
 * Auditioner Transient UI / Drawers / Drag-and-Drop Store (`createAuditionerUiStore`).
 */

import { batch, readonly, signal } from '../core/signals.js';

export function createAuditionerUiStore(initial = {}) {
  const sidebarOpen = signal(Boolean(initial.sidebarOpen ?? false));
  const masterOpen = signal(Boolean(initial.masterOpen ?? false));
  const fileDropActive = signal(Boolean(initial.fileDropActive ?? false));
  const dragPayload = signal(initial.dragPayload ?? null);
  const dropInsertIndex = signal(initial.dropInsertIndex ?? null);

  return {
    sidebarOpen: readonly(sidebarOpen),
    masterOpen: readonly(masterOpen),
    fileDropActive: readonly(fileDropActive),
    dragPayload: readonly(dragPayload),
    dropInsertIndex: readonly(dropInsertIndex),

    // ---- Action Methods ----
    setSidebarOpen(open) {
      sidebarOpen.value = Boolean(open);
    },

    toggleMasterOpen() {
      masterOpen.value = !masterOpen.peek();
    },

    setFileDropActive(active) {
      fileDropActive.value = Boolean(active);
    },

    setDragPayload(payload) {
      batch(() => {
        dragPayload.value = payload;
        if (!payload) {
          dropInsertIndex.value = null;
        }
      });
    },

    setDropInsertIndex(idx) {
      dropInsertIndex.value = idx;
    },
  };
}
