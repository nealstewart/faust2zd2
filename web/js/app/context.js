/**
 * Imperative Shell Context for the Stomphacks ZD2 WebAssembly Auditioner (Signals Architecture).
 */

import { createAudioDriver, createStandardAudioCallbacks } from '../audio/audio-driver.js';
import {
  bindAuditionerEffects,
  createAuditionerActions,
  createAuditionerStores,
} from '../stores/auditioner-stores.js';
import { mountAuditionerApp } from '../views/render.js';

export function createAppContext(deps = {}) {
  const root = deps.root ?? document.getElementById('app-root');
  const stores = createAuditionerStores();
  const audio = createAudioDriver(stores, createStandardAudioCallbacks(stores));
  const actions = createAuditionerActions({ stores, audio }, deps);
  const ctx = { root, stores, actions, audio };

  bindAuditionerEffects(stores, audio);
  const unmount = mountAuditionerApp(root, ctx);

  return {
    ...ctx,
    dispose() {
      unmount();
      stores.dispose();
    },
  };
}
