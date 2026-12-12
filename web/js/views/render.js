/**
 * Auditioner Fine-Grained Signals + `lit-html` DOM Mount (`mountAuditionerApp`).
 */

import { appView } from './app-view.js';
import { mountSignalShell } from './render-shell.js';

export function mountAuditionerApp(root, ctx) {
  return mountSignalShell(root, () => appView(ctx), ctx.stores.scope);
}
