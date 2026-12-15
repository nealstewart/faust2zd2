/**
 * Fine-Grained Signals + `lit-html` view for Studio Stage 4: Build.
 *
 * Dedicated `.ZD2` / `.ZIC` build stage featuring:
 *   - Intuitive 5-milestone visual build progress bar & status headline
 *   - Optional collapsible build log drawer (viewable on demand, hidden by default)
 *   - Downloadable `.ZD2` / `.ZIC` artifacts & parsed `REPORT.md` verification summary
 *   - Serverless Mode `.dsp` + 1-Bit Icon PNG bundle export
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { setInnerHtml } from '../../js/views/paint-directive.js';
import { watch } from '../../js/views/signal-directives.js';

export const buildStepView = ({ stores, actions }) => {
  const { nav, project, build, pedal } = stores;

  return html`
    <section
      id="step-build"
      class=${watch(() => `step-view${nav.activeStep.value === 'build' ? ' active' : ''}`)}
    >
      <div class="step-centered" style="gap:14px;">
        ${watch(() => {
          const isServerless = pedal.serverlessMode.value;
          const flowState = stores.flow.value;
          const rawSlug =
            project.slug.value ||
            (project.name.value.trim() || 'custom_fx').toLowerCase().replace(/[^a-z0-9_-]+/g, '') ||
            'custom_fx';

          if (isServerless) {
            const isExportCta = flowState.actionId === 'export-dsp';
            const isNextCta = flowState.actionId === 'goto-deploy';
            return html`
              <div class="studio-card">
                <div class="card-head">
                  <div>
                    <h2>Export Effect Bundle (Serverless Mode)</h2>
                    <p class="step-lead" style="margin:4px 0 0;">
                      Download your synced <code>${rawSlug}.dsp</code> and 1-bit pedal icons to build a hardware <code>.ZD2</code> locally or with Podman.
                    </p>
                  </div>
                  <span class="status-pill ok">Browser WASM</span>
                </div>

                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  <button
                    id="exportDspBtn"
                    type="button"
                    class="btn ${isExportCta ? 'btn-cta' : 'btn-done'} btn-sm"
                    @click=${() => actions.downloadDspFile()}
                  >${isExportCta ? `↓ Download ${rawSlug}.dsp` : `↓ Downloaded ${rawSlug}.dsp ✓`}</button>
                  <button
                    id="exportIconsBtn"
                    type="button"
                    class="btn btn-ghost btn-sm"
                    @click=${() => actions.downloadIconPngs()}
                  >↓ Download Icon PNGs (72×97 &amp; 102×128)</button>
                  <a
                    href="https://github.com/nealstewart/faust2zd2#readme"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="btn btn-ghost btn-sm"
                  >Install faust2zd2 (README) ↗</a>
                </div>

                <div class="step-footer">
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    data-goto-step="package"
                    @click=${() => nav.setStep('package')}
                  >← Back to Package</button>
                  <div class="step-footer-hint">${flowState.hint}</div>
                  <button
                    type="button"
                    class="btn ${isNextCta ? 'btn-cta' : 'btn-ghost'} btn-sm"
                    data-goto-step="deploy"
                    @click=${() => nav.setStep('deploy')}
                  >Continue: Copy to Pedal →</button>
                </div>
              </div>
            `;
          }

          const gateCls = build.gateCls.value;
          const gateText = build.gateText.value;
          const building = build.building.value;
          const isStale = build.isStale.value;
          const stages = build.stages.value;
          const logsOpen = build.logsOpen.value;
          const prog = build.progress.value;
          const curJob = build.job.value;
          const artifacts = curJob?.artifacts || [];
          const reportHtml = build.reportHtml.value;
          const isBuildCta = flowState.actionId === 'build-zd2';
          const isNextCta = flowState.actionId === 'goto-deploy';
          const buildLabel = building
            ? 'Building .ZD2…'
            : curJob && curJob.installable
            ? 'Rebuild .ZD2 / .ZIC'
            : 'Build .ZD2 / .ZIC';

          return html`
            <div class="studio-card">
              <div class="card-head">
                <div>
                  <h2>Build &amp; Verify <code>.ZD2</code> / <code>.ZIC</code> Container</h2>
                  <p class="step-lead" style="margin:4px 0 0;">
                    Compiles your C674x ELF, packs metadata &amp; 1-bit icon into a signed Zoom module, and verifies CRC32 and <code>REPORT.md</code>.
                  </p>
                </div>
                <div class="card-actions">
                  ${isStale && !building
                    ? html`<span class="status-pill warn" title="DSP, metadata, or icon changed since last .ZD2 build">Needs Rebuild</span>`
                    : null}
                  <span
                    id="buildGateBadge"
                    class="status-pill${gateCls ? ` ${gateCls}` : ''}"
                  >${gateText}</span>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    title="Save .dsp and icon to effects/<slug>/"
                    @click=${() => actions.saveProject(false)}
                  >Save to Workspace</button>
                  <button
                    id="buildBtn"
                    type="button"
                    class="btn ${isBuildCta ? 'btn-cta' : 'btn-ghost'} btn-sm"
                    ?disabled=${building}
                    @click=${() => actions.startBuild()}
                  >${buildLabel}</button>
                </div>
              </div>

              <!-- Intuitive Visual Build Progress Panel -->
              <div class="build-progress-panel ${prog.tone}">
                <div class="build-progress-head">
                  <span class="build-progress-headline">${prog.headline}</span>
                  <span class="build-progress-pct mono">${prog.pct}%</span>
                </div>
                <div class="build-progress-track" role="progressbar" aria-valuenow=${String(prog.pct)} aria-valuemin="0" aria-valuemax="100">
                  <div
                    class="build-progress-fill ${prog.tone}"
                    style="width:${prog.pct}%"
                  ></div>
                </div>
                <div class="build-milestones">
                  ${prog.milestones.map((m, idx) => html`
                    <div class="build-milestone ${m.status}">
                      <span class="build-milestone-dot">
                        ${m.status === 'done'
                          ? '✓'
                          : m.status === 'failed'
                          ? '✕'
                          : String(idx + 1)}
                      </span>
                      <span class="build-milestone-label">${m.label}</span>
                    </div>
                  `)}
                </div>
              </div>

              <!-- Artifacts & Optional Collapsible Build Log Toggle -->
              <div class="build-meta-row">
                ${artifacts.length > 0
                  ? html`
                      <div id="artifactLinks" class="artifact-links">
                        ${artifacts.map((fname) => html`
                          <a
                            href="/api/build/${curJob.build_id}/artifacts/${encodeURIComponent(fname)}"
                            class="btn btn-ghost btn-sm"
                            download=${fname}
                          >↓ ${fname}</a>
                        `)}
                      </div>
                    `
                  : html`<div id="artifactLinks" class="artifact-links hidden"></div>`}

                ${stages.length > 0
                  ? html`
                      <button
                        id="toggleBuildLogBtn"
                        type="button"
                        class="btn btn-ghost btn-sm build-log-toggle"
                        aria-expanded=${String(logsOpen)}
                        @click=${() => build.toggleLogs()}
                      >${logsOpen ? '▾ Hide Build Log' : `▸ View Build Log (${stages.length})`}</button>
                    `
                  : null}
              </div>

              ${stages.length > 0 && logsOpen
                ? html`
                    <div id="stageList" class="stage-list mono">
                      ${stages.map((line) => html`<div>${line}</div>`)}
                    </div>
                  `
                : html`<div id="stageList" class="stage-list mono hidden"></div>`}

              <div
                id="reportViewer"
                class="parsed-report-box"
                ${setInnerHtml(reportHtml)}
              ></div>

              <div class="step-footer">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  data-goto-step="package"
                  @click=${() => nav.setStep('package')}
                >← Back to Package</button>
                <div class="step-footer-hint">${flowState.hint}</div>
                <div class="step-footer-actions">
                  <button
                    id="viewAsmShortcutBtn"
                    type="button"
                    class="btn btn-ghost btn-sm"
                    @click=${() => nav.inspectAsmShortcut()}
                  >Inspect C674x Asm</button>
                  <button
                    type="button"
                    class="btn ${isNextCta ? 'btn-cta' : 'btn-ghost'} btn-sm"
                    data-goto-step="deploy"
                    @click=${() => nav.setStep('deploy')}
                  >Continue: Copy to Pedal →</button>
                </div>
              </div>
            </div>
          `;
        })}
      </div>
    </section>
  `;
};
