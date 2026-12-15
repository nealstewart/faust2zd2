/**
 * Auditioner Transient UI / Drawers / Drag-and-Drop Store (`createAuditionerUiStore`).
 */

import { batch, readonly, signal } from '../core/signals.js';

export function createAuditionerUiStore(initial = {}) {
  const sidebarOpen = signal(Boolean(initial.sidebarOpen ?? false));
  const masterOpen = signal(Boolean(initial.masterOpen ?? false));
  const sourceDrawerOpen = signal(Boolean(initial.sourceDrawerOpen ?? false));
  const chainsDrawerOpen = signal(Boolean(initial.chainsDrawerOpen ?? false));
  const fileDropActive = signal(Boolean(initial.fileDropActive ?? false));
  const dragPayload = signal(initial.dragPayload ?? null);
  const dropInsertIndex = signal(initial.dropInsertIndex ?? null);

  return {
    sidebarOpen: readonly(sidebarOpen),
    masterOpen: readonly(masterOpen),
    sourceDrawerOpen: readonly(sourceDrawerOpen),
    chainsDrawerOpen: readonly(chainsDrawerOpen),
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

    setSourceDrawerOpen(open) {
      sourceDrawerOpen.value = Boolean(open);
    },

    toggleSourceDrawerOpen() {
      sourceDrawerOpen.value = !sourceDrawerOpen.peek();
    },

    setChainsDrawerOpen(open) {
      chainsDrawerOpen.value = Boolean(open);
    },

    toggleChainsDrawerOpen() {
      chainsDrawerOpen.value = !chainsDrawerOpen.peek();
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
