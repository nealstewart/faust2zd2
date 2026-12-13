/**
 * Fine-Grained Signals + `lit-html` view for Studio Step 1: Draft & Audition
 * (Tabbed Faust DSP / Compiled C / C674x Asm / Manifest JSON Editor + Live Kernel Knobs).
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { pedalKnobView } from '../../js/views/knob-view.js';
import { setInnerHtml, syncValue } from '../../js/views/paint-directive.js';
import { watch } from '../../js/views/signal-directives.js';

export const draftStepView = ({ stores, actions }) => {
  const { nav, project, preview, pedal, tempo, copyBtnModel } = stores;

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
            ${watch(() => {
              const flowState = stores.flow.value;
              const isCompileCta = flowState.actionId === 'compile-preview';
              const isStale = preview.active.value && preview.isStale.value;
              const isCompiling = preview.compiling.value;
              const btnLabel = isCompiling
                ? 'Compiling…'
                : isStale
                ? '▶ Recompile & Preview'
                : '▶ Compile & Preview';
              return html`
                <div class="card-actions">
                  <button
                    id="wasmPreviewBtn"
                    type="button"
                    class="btn ${isCompileCta ? 'btn-cta' : 'btn-ghost'} btn-sm"
                    title="Compile Faust → WASM live preview (Ctrl+S)"
                    ?disabled=${isCompiling}
                    @click=${() => actions.compilePreview()}
                  >${btnLabel}</button>
                  <button
                    id="wasmStopBtn"
                    type="button"
                    class="btn btn-ghost btn-sm"
                    ?disabled=${!preview.active.value}
                    @click=${() => actions.stopPreview()}
                  >■ Stop</button>
                </div>
              `;
            })}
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
            const isServerless = pedal.serverlessMode.value;
            const rawTab = nav.activeEditorTab.value;
            const tab = isServerless && (rawTab === 'c' || rawTab === 'asm') ? 'dsp' : rawTab;
            const copyBtn = copyBtnModel.value;
            return html`
              <div class="editor-tabs" role="tablist">
                <button
                  type="button"
                  class="editor-tab-btn${tab === 'dsp' ? ' active' : ''}"
                  data-editor-tab="dsp"
                  @click=${() => nav.setEditorTab('dsp')}
                >Faust DSP</button>
                ${isServerless
                  ? null
                  : html`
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
                    `}
                <button
                  type="button"
                  class="editor-tab-btn${tab === 'manifest' ? ' active' : ''}"
                  data-editor-tab="manifest"
                  @click=${() => nav.setEditorTab('manifest')}
                >Manifest JSON</button>
                <button
                  id="copyCompiledCBtn"
                  type="button"
                  class="btn btn-ghost btn-sm editor-tab-copy${!isServerless && copyBtn.visible ? '' : ' hidden'}"
                  title="Copy tab contents to clipboard"
                  @click=${() => actions.copyEditorTab()}
                >${copyBtn.label}</button>
              </div>
            `;
          })}

          ${watch(() => {
            const dspModel = project.dspEditorModel.value;
            const code = project.dspCode.value;
            const rawTab = nav.activeEditorTab.value;
            const isServerless = pedal.serverlessMode.value;
            const active = rawTab === 'dsp' || (isServerless && (rawTab === 'c' || rawTab === 'asm'));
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
            const active = !pedal.serverlessMode.value && nav.activeEditorTab.value === 'c';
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
            const active = !pedal.serverlessMode.value && nav.activeEditorTab.value === 'asm';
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

        <!-- Right: Live Zoom MS-70CDR+ Stompbox Preview -->
        ${watch(() => {
          const params = preview.params.value || [];
          const paramValues = preview.paramValues.value;
          const bpm = tempo.bpm.value;
          const fxTitle = (project.name.value || project.slug.value || 'UNTITLED FX').trim();

          return html`
            <div class="studio-pedal-col">
              <div class="studio-pedal-card">
                <div class="studio-pedal-head">
                  <h2>Live Effect Unit</h2>
                  <div class="card-actions">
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
                    >Rand</button>
                  </div>
                </div>

                <div class="studio-pedal-lcd">
                  <span class="studio-pedal-lcd-title">${fxTitle.toUpperCase()}</span>
                  <span id="faustKnobCount" class="studio-pedal-lcd-meta">
                    ${params.length} ${params.length === 1 ? 'KNOB' : 'KNOBS'}
                  </span>
                </div>

                <div id="faustKnobsContainer" class="studio-pedal-params">
                  ${params.length === 0
                    ? html`<div class="studio-pedal-empty">Click <strong>Compile &amp; Preview</strong> (or press <code>Ctrl+S</code>) to compile your Faust DSP to WebAssembly and bind live pedal knobs here.</div>`
                    : params.map((p) => {
                        const cur = paramValues[p.name] ?? p.default ?? 0;
                        const isEnum = Array.isArray(p.values) && p.values.length > 0;
                        if (isEnum) {
                          return html`
                            <div
                              class="param-cell wide"
                              title="${p.name} (slot ${p.slot}, curve=${p.curve || 'linear'})"
                            >
                              <div class="param-label">${p.name}</div>
                              ${p.values.length <= 6
                                ? html`
                                    <div class="seg-group">
                                      ${p.values.map((lbl, idx) => html`
                                        <button
                                          type="button"
                                          class="seg-btn${idx === cur ? ' active' : ''}"
                                          @click=${() => preview.setParam(p.name, idx)}
                                        >${lbl}</button>
                                      `)}
                                    </div>
                                  `
                                : html`
                                    <select
                                      class="select-input select-sm"
                                      .value=${String(cur)}
                                      @change=${(e) =>
                                        preview.setParam(p.name, parseInt(e.target.value, 10))}
                                    >
                                      ${p.values.map((lbl, idx) => html`
                                        <option value=${String(idx)} .selected=${idx === cur}>${lbl}</option>
                                      `)}
                                    </select>
                                  `}
                            </div>
                          `;
                        }
                        return pedalKnobView({
                          param: {
                            ...p,
                            min: p.min ?? 0,
                            max: p.max ?? 100,
                            default: p.default ?? 0,
                            explanation: `${p.name} (slot ${p.slot}, curve=${p.curve || 'linear'})`,
                          },
                          value: cur,
                          bpm,
                          onChange: (nextVal) => preview.setParam(p.name, nextVal),
                        });
                      })}
                </div>

                <div class="studio-pedal-footer">
                  ${(() => {
                    const flowState = stores.flow.value;
                    const isNextCta = flowState.actionId === 'goto-test';
                    return html`
                      <div class="studio-pedal-hint">${flowState.hint}</div>
                      <button
                        type="button"
                        class="btn ${isNextCta ? 'btn-cta' : 'btn-ghost'} btn-sm"
                        data-goto-step="test"
                        @click=${() => nav.setStep('test')}
                      >Continue: Test &amp; Debug →</button>
                    `;
                  })()}
                  <div class="studio-pedal-tip">
                    <code>Ctrl+S</code> hot-swaps WASM · <code>Space</code> A/B bypass · Drag/scroll knobs
                  </div>
                </div>
              </div>
            </div>
          `;
        })}
      </div>
    </section>
  `;
};
