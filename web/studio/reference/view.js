/**
 * Fine-Grained Signals + `lit-html` view and mount for the Faust Allowlist & `pedal.lib` Reference page.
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
          <div class="brand-title-row">
            <h1>Zoom Faust FX</h1>
            <nav class="app-nav" aria-label="Workspace Switcher">
              <a class="nav-ref-link" href="./index.html" title="WebAssembly Pedalboard Auditioner">Auditioner</a>
              <a class="nav-ref-link" href="./studio.html" title="Browser Faust DSP Studio">Studio</a>
              <a class="nav-ref-link active" href="./reference.html" aria-current="page" title="Supported &amp; unsupported Faust functions on MS Plus">Reference</a>
            </nav>
          </div>
          <div class="subtitle">Supported &amp; Unsupported Faust Modules, <code>pedal.lib</code> Helpers, and Hardware Constraints</div>
        </div>
      </div>
    </header>

    <div class="ref-wrap">
      <div class="studio-card">
        <div class="card-head">
          <h2>Authoring Guide &amp; Specification</h2>
          <div class="card-actions" style="display:flex;gap:6px;flex-wrap:wrap;">
            <a
              href="https://github.com/nealstewart/zoom-faust-fx/blob/main/docs/writing-effects.md"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-primary btn-sm"
            >Authoring Guide (GitHub) ↗</a>
            <a href="./llms-full.txt" class="btn btn-ghost btn-sm">llms-full.txt</a>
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
              placeholder="Filter by function, module, replacement, or note (e.g. pd_osc, freeverb, adaa, hbargraph)..."
              ${syncValue(store.query.value)}
              @input=${(e) => store.setQuery(e.target.value)}
            />
          `)}
          <span id="refCount" class="status-pill">${watch(store.countLabel)}</span>
        </div>
      </div>

      <section class="studio-card">
        <div class="card-head">
          <h2><code>pedal.lib</code> Helper Reference (41 Functions)</h2>
          <span class="status-pill ok">import("pedal.lib");</span>
        </div>
        <p class="muted" style="margin:0;font-size:12.5px;line-height:1.5;">
          Portable standard Faust in <code>effects/pedal.lib</code>, shadowed on C674x builds by
          <code>lib_c674x/pedal.lib</code> to hoist Q31 LFOs into Loop 1 and bind live pedal BPM/footswitch hooks.
          Time, delay, and runtime helpers are also automatically scaled and widened at 2x/8x sample rates by
          <code>zoom-faust-fx check aliasing</code>.
        </p>
        <table class="ref-table">
          <thead>
            <tr><th>Category</th><th>Function</th><th>Use Instead Of</th><th>Notes</th></tr>
          </thead>
          <tbody>
            ${watch(() =>
              store.pedalLib.value.map((r) => html`
                <tr class="ref-row">
                  <td class="muted">${r.category}</td>
                  <td><code>${r.fn}</code></td>
                  <td><code>${r.insteadOf}</code></td>
                  <td>${r.notes}</td>
                </tr>
              `)
            )}
          </tbody>
        </table>
      </section>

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
