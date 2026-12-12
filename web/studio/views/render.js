/**
 * Studio Fine-Grained Signals + `lit-html` DOM Mount (`mountStudioApp`).
 */

import { mountSignalShell } from '../../js/views/render-shell.js';
import { studioAppView } from './app-view.js';

export function mountStudioApp(root, ctx) {
  return mountSignalShell(root, () => studioAppView(ctx), ctx.stores.scope);
}
