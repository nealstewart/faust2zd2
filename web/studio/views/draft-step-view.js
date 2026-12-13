/**
 * Fine-Grained Signals + `lit-html` view for Studio Step 1: Draft & Audition
 * (Tabbed Faust DSP / Compiled C / C674x Asm / Manifest JSON Editor + Live Kernel Knobs).
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { setInnerHtml, syncValue } from '../../js/views/paint-directive.js';
import { watch } from '../../js/views/signal-directives.js';

export const draftStepView = ({ stores, actions }) => {
  const { nav, project, preview, copyBtnModel } = stores;

  const onEditorScroll = (e) => {
    const ta = e.currentTarget;
    const pane = ta.closest('#editorPane-dsp');
    if (!pane) return;
    const gutter = pane.querySelector('#editorGutter');
    const hl = pane.querySelector('#dspHighlight');
    if (gutter) gutter.scrollTop = ta.scrollTop;
    if (hl) {
      hl.scrollTop = ta.scrollTop;
      hl.scrollLeft = ta.scrollLeft;
    }
  };

  const onEditorKeyDown = (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = ta.value.substring(0, start) + '  ' + ta.value.substring(end);
      ta.value = next;
      ta.selectionStart = ta.selectionEnd = start + 2;
      project.updateField({ dspCode: next });
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (e.shiftKey) actions.saveProject(false);
      else actions.compilePreview();
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      actions.compilePreview();
    }
  };

  return html`
    <section
      id="step-draft"
      class=${watch(() => `step-view${nav.activeStep.value === 'draft' ? ' active' : ''}`)}
    >
      <div class="step-split-draft">
        <!-- Left: Wide Tabbed Code & Disassembly Editor -->
        <div class="studio-card">
          <div class="card-head">
            <h2>Faust DSP &amp; Generated Code</h2>
            ${watch(() => html`
              <div class="card-actions">
                <label
                  class="btn btn-ghost btn-sm"
                  title="Import a local .dsp file into the editor"
                  style="cursor:pointer;"
                >
                  📂 Import .dsp
                  <input
                    id="importDspInput"
                    type="file"
                    accept=".dsp,text/plain"
                    hidden
                    @change=${(e) => {
                      const f = e.target.files?.[0];
                      if (f) actions.importDspFile(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  id="wasmPreviewBtn"
                  type="button"
                  class="btn btn-primary btn-sm"
                  title="Compile Faust → WASM live preview (Ctrl+S)"
                  ?disabled=${preview.compiling.value}
                  @click=${() => actions.compilePreview()}
                >▶ Compile &amp; Preview</button>
                <button
                  id="wasmStopBtn"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  ?disabled=${!preview.active.value}
                  @click=${() => actions.stopPreview()}
                >■ Stop</button>
              </div>
            `)}
          </div>

          ${watch(() => {
            const diag = project.diagnostic.value;
            const diagLine = diag?.line;
            const diagStageText = diag
              ? `[${diag.stage}]${diagLine ? ` Line ${diagLine}${diag.column ? `:${diag.column}` : ''}` : ''}`
              : 'Error';

            return html`
              <div id="diagBanner" class="diag-banner${diag ? '' : ' hidden'}">
                <div class="diag-banner-head">
                  <strong id="diagStage">${diagStageText}</strong>
                  <button
                    id="diagJumpBtn"
                    type="button"
                    class="btn btn-ghost btn-sm${diagLine ? '' : ' hidden'}"
                    @click=${() => actions.jumpToLine(diagLine)}
                  >Jump to line</button>
                </div>
                <div id="diagMessage" class="mono">${diag?.message || ''}</div>
                <div
                  id="diagSuggestion"
                  class="diag-suggestion${diag?.suggestion ? '' : ' hidden'}"
                >${diag?.suggestion ? `Tip: ${diag.suggestion}` : ''}</div>
              </div>
            `;
          })}

          ${watch(() => {
            const tab = nav.activeEditorTab.value;
            const copyBtn = copyBtnModel.value;
            return html`
              <div class="editor-tabs" role="tablist">
                <button
                  type="button"
                  class="editor-tab-btn${tab === 'dsp' ? ' active' : ''}"
                  data-editor-tab="dsp"
                  @click=${() => nav.setEditorTab('dsp')}
                >Faust DSP</button>
                <button
                  type="button"
                  class="editor-tab-btn${tab === 'c' ? ' active' : ''}"
                  data-editor-tab="c"
                  @click=${() => nav.setEditorTab('c')}
                >
                  Compiled C <span id="kernelMetaSummary" class="tab-meta mono">${preview.kernelMeta.value}</span>
                </button>
                <button
                  type="button"
                  class="editor-tab-btn${tab === 'asm' ? ' active' : ''}"
                  data-editor-tab="asm"
                  @click=${() => nav.setEditorTab('asm')}
                >
                  C674x Asm <span id="asmMetaSummary" class="tab-meta mono">${preview.asmMeta.value}</span>
                </button>
                <button
                  type="button"
                  class="editor-tab-btn${tab === 'manifest' ? ' active' : ''}"
                  data-editor-tab="manifest"
                  @click=${() => nav.setEditorTab('manifest')}
                >Manifest JSON</button>
                <button
                  id="copyCompiledCBtn"
                  type="button"
                  class="btn btn-ghost btn-sm editor-tab-copy${copyBtn.visible ? '' : ' hidden'}"
                  title="Copy tab contents to clipboard"
                  @click=${() => actions.copyEditorTab()}
                >${copyBtn.label}</button>
              </div>
            `;
          })}

          ${watch(() => {
            const dspModel = project.dspEditorModel.value;
            const code = project.dspCode.value;
            const active = nav.activeEditorTab.value === 'dsp';
            return html`
              <div id="editorPane-dsp" class="editor-tab-pane${active ? ' active' : ''}">
                <div class="editor-wrap editor-wrap-tall">
                  <div id="editorGutter" class="editor-gutter mono" aria-hidden="true">${dspModel.gutter}</div>
                  <div class="editor-stage">
                    <pre
                      id="dspHighlight"
                      class="editor-highlight mono"
                      aria-hidden="true"
                      ${setInnerHtml(dspModel.highlightedHtml)}
                    ></pre>
                    <textarea
                      id="dspEditor"
                      class="code-editor mono"
                      spellcheck="false"
                      wrap="off"
                      ${syncValue(code)}
                      @input=${(e) => project.updateField({ dspCode: e.target.value })}
                      @scroll=${onEditorScroll}
                      @keydown=${onEditorKeyDown}
                    ></textarea>
                  </div>
                </div>
              </div>
            `;
          })}

          ${watch(() => {
            const cModel = preview.compiledCModel.value;
            const active = nav.activeEditorTab.value === 'c';
            return html`
              <div id="editorPane-c" class="editor-tab-pane${active ? ' active' : ''}">
                <div class="editor-wrap editor-wrap-tall">
                  <div id="cViewerGutter" class="editor-gutter mono" aria-hidden="true">${cModel.gutter}</div>
                  <pre
                    id="generatedCViewer"
                    class="code-viewer-pre mono"
                    ${setInnerHtml(cModel.highlightedHtml)}
                    @scroll=${(e) => {
                      const gutter = e.currentTarget.previousElementSibling;
                      if (gutter) gutter.scrollTop = e.currentTarget.scrollTop;
                    }}
                  ></pre>
                </div>
              </div>
            `;
          })}

          ${watch(() => {
            const asm = preview.asmModel.value;
            const active = nav.activeEditorTab.value === 'asm';
            return html`
              <div id="editorPane-asm" class="editor-tab-pane${active ? ' active' : ''}">
                <div class="editor-wrap editor-wrap-tall">
                  <div id="asmViewerGutter" class="editor-gutter mono" aria-hidden="true">${asm.gutter}</div>
                  <pre
                    id="generatedAsmViewer"
                    class="code-viewer-pre mono"
                    ${setInnerHtml(asm.highlightedHtml)}
                    @scroll=${(e) => {
                      const gutter = e.currentTarget.previousElementSibling;
                      if (gutter) gutter.scrollTop = e.currentTarget.scrollTop;
                    }}
                  ></pre>
                </div>
              </div>
            `;
          })}

          ${watch(() => {
            const mf = preview.manifestModel.value;
            const active = nav.activeEditorTab.value === 'manifest';
            return html`
              <div id="editorPane-manifest" class="editor-tab-pane${active ? ' active' : ''}">
                <div class="editor-wrap editor-wrap-tall">
                  <pre
                    id="generatedManifestViewer"
                    class="code-viewer-pre mono"
                    ${setInnerHtml(mf.highlightedHtml)}
                  ></pre>
                </div>
              </div>
            `;
          })}

          <div id="wasmStatus" class="status-line muted">${watch(preview.statusText)}</div>
        </div>

        <!-- Right: Live Kernel Knobs -->
        ${watch(() => {
          const params = preview.params.value || [];
          const paramValues = preview.paramValues.value;

          return html`
            <div class="studio-card">
              <div class="card-head">
                <h2>Live Effect Knobs</h2>
                <div class="card-actions">
                  <span id="faustKnobCount" class="muted mono" style="font-size:12px;">
                    ${params.length} ${params.length === 1 ? 'knob' : 'knobs'}
                  </span>
                  <button
                    id="resetKnobsBtn"
                    type="button"
                    class="btn btn-ghost btn-sm"
                    title="Reset knobs to defaults"
                    @click=${() => preview.resetParams()}
                  >Reset</button>
                  <button
                    id="randKnobsBtn"
                    type="button"
                    class="btn btn-ghost btn-sm"
                    title="Randomize knobs"
                    @click=${() => actions.randomizePreviewParams()}
                  >🎲</button>
                </div>
              </div>

              <div id="faustKnobsContainer" class="faust-knobs-grid" style="flex:1;align-content:start;">
                ${params.length === 0
                  ? html`<div class="muted" style="font-size:12px;">Compile Preview to bind kernel parameters.</div>`
                  : params.map((p) => {
                      const cur = paramValues[p.name] ?? p.default;
                      const fmtVal =
                        Array.isArray(p.values) && p.values[cur] !== undefined
                          ? String(p.values[cur])
                          : String(cur);

                      return html`
                        <div class="faust-knob-card">
                          <div class="faust-knob-top">
                            <span
                              class="faust-knob-name"
                              title="${p.name} (slot ${p.slot}, curve=${p.curve || 'linear'})"
                            >${p.name}</span>
                            <span class="faust-knob-val mono">${fmtVal}</span>
                          </div>
                          ${Array.isArray(p.values) && p.values.length > 0
                            ? html`
                                <select
                                  class="select-input"
                                  style="font-size:11px;padding:2px 4px;"
                                  .value=${String(cur)}
                                  @change=${(e) =>
                                    preview.setParam(p.name, parseInt(e.target.value, 10))}
                                >
                                  ${p.values.map((lbl, idx) => html`
                                    <option value=${String(idx)} .selected=${idx === cur}>${lbl}</option>
                                  `)}
                                </select>
                              `
                            : html`
                                <input
                                  type="range"
                                  min=${String(p.min ?? 0)}
                                  max=${String(p.max ?? 100)}
                                  step="1"
                                  .value=${String(cur)}
                                  @input=${(e) =>
                                    preview.setParam(p.name, parseFloat(e.target.value))}
                                />
                              `}
                        </div>
                      `;
                    })}
              </div>

              <div class="step-footer">
                <span class="muted" style="font-size:11.5px;">
                  Tip: <code>Ctrl+S</code> hot-swaps WASM · <code>Space</code> toggles A/B bypass
                </span>
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  data-goto-step="test"
                  @click=${() => nav.setStep('test')}
                >Continue: Test &amp; Debug →</button>
              </div>
            </div>
          `;
        })}
      </div>
    </section>
  `;
};
