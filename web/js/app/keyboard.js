/**
 * Shared Global Keyboard & Gesture Adapters (Signals + Action Methods):
 *  - `bindBenchKeyboard`: `Space` = Global Bypass, `Z-M`/`Q-I` Renoise 2-octave keyboard
 *    when on Synth tab, plus iOS pointerdown AudioContext unlock. Reused by Auditioner & Studio.
 *  - `initGlobalListeners`: extends `bindBenchKeyboard` with Auditioner mobile drawer `Escape`
 *    and window external audio file drag-and-drop.
 */

import { KEYBOARD_NOTES } from '../core/constants.js';

export function bindBenchKeyboard({ stores, actions, audio, onEscape = null }) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const { master, sources } = stores;

  document.addEventListener(
    'pointerdown',
    () => audio.unlockOnGesture(),
    { passive: true }
  );

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.key === 'Escape' && onEscape) {
      onEscape();
      return;
    }
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    if (e.code === 'Space') {
      e.preventDefault();
      master.toggleGlobalBypass();
      return;
    }

    if (sources.activeTab.peek() === 'synth') {
      const k = e.key.toLowerCase();
      const note = KEYBOARD_NOTES.find((n) => n.key === k || n.altKey === k);
      if (note) {
        sources.synth.setKeyPressed(note.key, true);
        actions.triggerSynthNote(note.freq);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    const note = KEYBOARD_NOTES.find((n) => n.key === k || n.altKey === k);
    if (note) {
      sources.synth.setKeyPressed(note.key, false);
    }
  });
}

export function initGlobalListeners({ stores, actions, audio }) {
  const { ui } = stores;
  bindBenchKeyboard({
    stores,
    actions,
    audio,
    onEscape: () => ui.setSidebarOpen(false),
  });

  if (typeof window === 'undefined') return;

  window.addEventListener('dragover', (e) => {
    if (ui.dragPayload.peek()) return;
    const types = e.dataTransfer?.types ? Array.from(e.dataTransfer.types) : [];
    if (!types.includes('Files')) return;
    e.preventDefault();
    ui.setFileDropActive(true);
  });

  window.addEventListener('dragleave', (e) => {
    if (ui.dragPayload.peek()) return;
    if (e.relatedTarget === null) {
      ui.setFileDropActive(false);
    }
  });

  window.addEventListener('drop', (e) => {
    if (ui.dragPayload.peek()) return;
    ui.setFileDropActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('audio/')) {
      e.preventDefault();
      actions.loadLocalAudio(file);
    }
  });
}
