/**
 * Imperative Shell Context for Zoom Faust FX Studio IDE (Signals Architecture):
 * Reuses the unified `createAudioDriver`, `createStandardAudioCallbacks`, and `bindBenchKeyboard`
 * from `../../js/` — zero duplicate WebAudio or keyboard driver code.
 */

import {
  createAudioDriver,
  createStandardAudioCallbacks,
} from '../../js/audio/audio-driver.js';
import { bindBenchKeyboard } from '../../js/app/keyboard.js';
import {
  bindStudioEffects,
  createStudioActions,
  createStudioStores,
} from '../stores/studio-stores.js';
import { mountStudioApp } from '../views/render.js';

export function createStudioContext(deps = {}) {
  const root = deps.root ?? document.getElementById('app-root');
  const stores = createStudioStores();

  const audio = createAudioDriver(
    stores,
    createStandardAudioCallbacks(stores, {
      onSlotError: (err) =>
        stores.project.setDiagnostic({
          stage: 'worklet',
          message: `WASM Worklet error: ${err}`,
        }),
    }),
    { scopeByteTimeDomain: true }
  );

  const actions = createStudioActions({ stores, audio, root }, deps);
  const ctx = { root, stores, actions, audio };

  bindStudioEffects(stores, audio, deps.storage);
  const unmount = mountStudioApp(root, ctx);

  return {
    ...ctx,
    dispose() {
      unmount();
      stores.dispose();
    },
  };
}

export function initStudioGlobalKeys(ctx) {
  bindBenchKeyboard(ctx);
}
