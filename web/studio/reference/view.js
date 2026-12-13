/**
 * Fine-Grained Signals + `lit-html` view and mount for the Faust Allowlist Reference page.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { syncValue } from '../../js/views/paint-directive.js';
import { mountSignalShell } from '../../js/views/render-shell.js';
import { watch } from '../../js/views/signal-directives.js';

export const referenceAppView = (store) => html`
  <div class="studio-shell">
    <header class="topbar">
      <div class="brand">
        <div class="brand-logo">FX</div>
        <div>
          <h1>ZOOM FAUST FX REFERENCE <span class="badge-wasm">ALLOWLIST</span></h1>
          <div class="subtitle">Supported &amp; Unsupported Faust Modules, Functions, and Hardware Constraints</div>
        </div>
      </div>
      <div class="studio-header-actions">
        <a href="studio.html" class="btn btn-primary btn-sm">← Back to Studio</a>
        <a href="index.html" class="btn btn-ghost btn-sm">WASM Auditioner</a>
      </div>
    </header>

    <div class="ref-wrap">
      <div class="studio-card">
        <div class="card-head">
          <h2>Authoring Guide &amp; Specification</h2>
          <div class="card-actions" style="display:flex;gap:6px;flex-wrap:wrap;">
            <a href="./llms-full.txt" class="btn btn-primary btn-sm">Full Authoring Guide (Markdown)</a>
            <a href="./dist/studio/faust-spec.json" class="btn btn-ghost btn-sm">Spec (JSON)</a>
            <a href="./dist/studio/pedal.lib" class="btn btn-ghost btn-sm">pedal.lib</a>
          </div>
        </div>
        <p class="muted" style="margin:6px 0 0;font-size:12.5px;line-height:1.5;">
          Complete <code>declare</code> headers, pedal knob bracket syntax, hardware limits, and starter
          templates for writing Zoom MS Plus Faust <code>.dsp</code> effects in
          <a href="./studio.html">Studio</a>.
        </p>
      </div>

      <div class="studio-card">
        <div class="ref-search-bar">
          ${watch(() => html`
            <input
              id="refSearch"
              type="search"
              placeholder="Filter by function, module, or note (e.g. freeverb, compressor, svf, hbargraph)..."
              ${syncValue(store.query.value)}
              @input=${(e) => store.setQuery(e.target.value)}
            />
          `)}
          <span id="refCount" class="status-pill">${watch(store.countLabel)}</span>
        </div>
      </div>

      <div class="ref-grid">
        <section class="studio-card">
          <div class="card-head">
            <h2>Supported: <code>pedal.lib</code> &amp; Core Modules</h2>
            <span class="status-pill ok">Allowed</span>
          </div>
          <table class="ref-table">
            <thead>
              <tr><th>Module / Function</th><th>Status</th><th>Notes</th></tr>
            </thead>
            <tbody>
              ${watch(() =>
                store.allowed.value.map((r) => html`
                  <tr class="ref-row">
                    <td><code>${r.fn}</code></td>
                    <td class="tag-ok">${r.status}</td>
                    <td>${r.notes}</td>
                  </tr>
                `)
              )}
            </tbody>
          </table>
        </section>

        <section class="studio-card">
          <div class="card-head">
            <h2>Unsupported / Blocked Constructs</h2>
            <span class="status-pill fail">Blocked</span>
          </div>
          <table class="ref-table">
            <thead>
              <tr><th>Module / Construct</th><th>Status</th><th>Reason</th></tr>
            </thead>
            <tbody>
              ${watch(() =>
                store.blocked.value.map((r) => html`
                  <tr class="ref-row">
                    <td><code>${r.fn}</code></td>
                    <td class="tag-no">${r.status}</td>
                    <td>${r.notes}</td>
                  </tr>
                `)
              )}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  </div>
`;

export function mountReferenceApp(root, store) {
  return mountSignalShell(root, () => referenceAppView(store), store.scope);
}
