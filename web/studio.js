/**
 * Main entry point (Imperative Shell Mount) for Zoom Faust FX Studio IDE.
 *
 * Fine-Grained Local Signals + `lit-html` Architecture:
 *   - Shared bench stores (`telemetry`, `master`, `tempo`, `sources`) + Studio stores
 *     (`nav`, `project`, `preview`, `tests`, `icon`, `build`, `pedal`)
 *   - Explicit action methods + fine-grained `watch()` & `paintSignal()` DOM bindings
 */

import { createStudioContext, initStudioGlobalKeys } from './studio/app/context.js';

const ctx = createStudioContext();
initStudioGlobalKeys(ctx);
ctx.actions.boot();
