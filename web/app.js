/**
 * Main entry point (Imperative Shell Mount) for FAUST FX — WebAssembly Pedalboard Auditioner.
 *
 * Fine-Grained Local Signals + `lit-html` Architecture:
 *   - Isolated stores with read-only signals and explicit action methods
 *   - Fine-grained `watch()` & `paintSignal()` DOM bindings + reactive AudioWorklet delta effects
 */

import { createAppContext } from './js/app/context.js';
import { initGlobalListeners } from './js/app/keyboard.js';

const ctx = createAppContext();
initGlobalListeners(ctx);
ctx.actions.boot();
