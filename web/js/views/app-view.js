/**
 * Top-level Fine-Grained Signals + `lit-html` view composing the WebAssembly Pedalboard Auditioner shell.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { knobSvgDefsView } from './knob-view.js';
import { topbarView } from './topbar-view.js';
import { sourceBarView } from './source-bar-view.js';
import { sidebarView } from './sidebar-view.js';
import { pedalboardView } from './pedalboard-view.js';

export const appView = (ctx) => {
  const err = ctx.stores.catalog.bootError.value;
  if (err) {
    return html`
      <div style="padding:24px;color:#f87171">
        ${err}. Run <code>python web/build_wasm.py</code> first.
      </div>
    `;
  }

  return html`
    ${knobSvgDefsView()}
    <div class="app-shell">
      ${topbarView(ctx)}
      ${sourceBarView(ctx)}
      <div class="workspace">
        ${sidebarView(ctx)}
        ${pedalboardView(ctx)}
      </div>
    </div>
  `;
};
