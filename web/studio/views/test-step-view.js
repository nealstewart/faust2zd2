/**
 * Fine-Grained Signals + `lit-html` view for Studio Step 2: Automated Native C Kernel Test Suite.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { watch } from '../../js/views/signal-directives.js';

export const testStepView = ({ stores, actions }) => {
  const { nav, tests } = stores;

  return watch(() => {
    const active = nav.activeStep.value === 'test';
    const running = tests.running.value;
    const badgeCls = tests.badgeCls.value;
    const badgeText = tests.badgeText.value;
    const metrics = tests.metrics.value;
    const errorCard = tests.errorCard.value;
    const checks = tests.checks.value;

    return html`
      <section id="step-test" class="step-view${active ? ' active' : ''}">
        <div class="step-centered">
          <div class="studio-card">
            <div class="card-head">
              <h2>Automated Native C Kernel Test Suite</h2>
              <div class="card-actions">
                <span
                  id="testSuiteBadge"
                  class="status-pill${badgeCls ? ` ${badgeCls}` : ''}"
                >${badgeText}</span>
                <button
                  id="runTestsBtn"
                  type="button"
                  class="btn btn-primary btn-sm"
                  ?disabled=${running}
                  @click=${() => actions.runNativeTests()}
                >🧪 Run Native DSP Tests</button>
              </div>
            </div>

            <div id="testMetricsRow" class="test-metrics-row mono">
              ${metrics.map((m) => html`<span class="metric-chip">${m}</span>`)}
            </div>

            <div id="testChecksList" class="test-checks-list">
              ${running
                ? html`<div class="muted" style="font-size:12px;">Compiling native C kernel DLL &amp; running 4 automated DSP tests…</div>`
                : errorCard
                ? html`
                    <div class="test-check-card fail">
                      <div class="test-check-title">
                        <span>Compilation / Harness Error</span>
                        <span>FAIL</span>
                      </div>
                      <div class="test-check-detail mono">${errorCard}</div>
                    </div>
                  `
                : checks
                ? checks.map((chk) => html`
                    <div class="test-check-card ${chk.status}">
                      <div class="test-check-title">
                        <span>${chk.name}</span>
                        <span class="mono">${chk.status.toUpperCase()}</span>
                      </div>
                      <div class="test-check-detail mono">${chk.detail}</div>
                    </div>
                  `)
                : html`
                    <div class="muted" style="font-size:12.5px;padding:12px 0;">
                      Click <strong>🧪 Run Native DSP Tests</strong> to compile the exact C674x kernel to a native host DLL and verify:
                      <ul style="margin:6px 0 0 18px;line-height:1.6;">
                        <li><strong>Silence Stability</strong> — zero NaN/Inf, low noise floor, no DC runaway</li>
                        <li><strong>Gain Staging &amp; Headroom</strong> — pedal-calibrated guitar bus RMS, peak, DAC clip %, bypass unity</li>
                        <li><strong>Signal Processing &amp; Audibility</strong> — confirms wet signal is neither silent nor pure passthrough</li>
                        <li><strong>Parameter Sweep &amp; Memory Guard</strong> — fuzzes all knobs min→max and checks <code>SH_STATE_GUARD</code> integrity</li>
                      </ul>
                    </div>
                  `}
            </div>

            <div class="step-footer">
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                data-goto-step="draft"
                @click=${() => nav.setStep('draft')}
              >← Back to Draft</button>
              <button
                type="button"
                class="btn btn-primary btn-sm"
                data-goto-step="package"
                @click=${() => nav.setStep('package')}
              >Continue: Package &amp; Icon →</button>
            </div>
          </div>
        </div>
      </section>
    `;
  });
};
