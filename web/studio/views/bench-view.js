/**
 * Studio Multi-Source Audition & 60 Hz Telemetry Bench Bar (Signals + `lit-html`):
 * Composes shared `sourceTabsView`, `quickAudioStatusPillsView`, `sourcePanelsView`,
 * `meterPairView`, `masterSlidersView`, `tempoBoxView`, and `paintSignal`.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { STUDIO_SOURCE_TABS } from '../../js/core/constants.js';
import { drawStudioScope } from '../../js/visualizers/scope.js';
import {
  colorPeakMeterStyle,
  masterSlidersView,
  meterPairView,
  tempoBoxView,
} from '../../js/views/master-controls-view.js';
import {
  quickAudioStatusPillsView,
  sourcePanelsView,
  sourceTabsView,
} from '../../js/views/source-bar-view.js';
import { paintSignal, watch } from '../../js/views/signal-directives.js';

export const studioBenchView = ({ stores, actions }) => {
  const { telemetry, master, tempo, sources, nav, project } = stores;

  return html`
    <section
      id="studioBenchBar"
      class=${watch(() =>
        `source-bar studio-bench-bar${nav.benchCompact.value ? ' compact' : ''}`
      )}
    >
      <div class="bench-top-row">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          ${sourceTabsView({
            tabs: STUDIO_SOURCE_TABS,
            sources,
          })}
          ${quickAudioStatusPillsView({ telemetry, sources, actions })}
        </div>

        <div class="master-bar studio-master-bar">
          ${tempoBoxView({ tempo })}

          <div
            class="scope-box"
            id="scopeBox"
            title="Click to toggle Oscilloscope / FFT Spectrum"
            @click=${() => telemetry.toggleScopeMode()}
          >
            <canvas
              id="scopeCanvas"
              width="180"
              height="40"
              ${paintSignal(drawStudioScope, () => ({
                mode: telemetry.scopeMode.value,
                running: telemetry.isRunning.value,
                globalBypass: master.globalBypass.value,
                tick: telemetry.scopeTick.value,
                timeData: telemetry.timeData.value,
                freqData: telemetry.freqData.value,
              }))}
            ></canvas>
            <span id="scopeModeLabel" class="scope-label">${watch(() => telemetry.scopeMode.value.toUpperCase())}</span>
          </div>

          ${meterPairView({
            tag: 'IN',
            title: 'Input Peak L/R',
            idL: 'meterInL',
            idR: 'meterInR',
            getStyleL: () => colorPeakMeterStyle(telemetry.rawPeaks.value[0]),
            getStyleR: () => colorPeakMeterStyle(telemetry.rawPeaks.value[1]),
          })}

          ${masterSlidersView({
            master,
            showBalance: true,
            showValueReadouts: false,
          })}

          ${meterPairView({
            tag: 'OUT',
            title: 'Output Peak L/R',
            idL: 'meterOutL',
            idR: 'meterOutR',
            getStyleL: () => colorPeakMeterStyle(telemetry.rawPeaks.value[2]),
            getStyleR: () => colorPeakMeterStyle(telemetry.rawPeaks.value[3]),
          })}

          ${watch(() => {
            const hb = telemetry.healthBadge.value;
            return html`
              <button
                id="healthLatchBtn"
                type="button"
                class="status-pill status-pill-btn ${hb.cls}"
                title="DSP Audio Health (click to reset latch)"
                @click=${() => telemetry.resetHealth()}
              >${hb.text}</button>
            `;
          })}

          ${watch(() => {
            const bypassed = master.globalBypass.value;
            return html`
              <button
                id="abBypassBtn"
                type="button"
                class="btn btn-bypass btn-sm${bypassed ? ' bypassed' : ''}"
                title="A/B Bypass (Space)"
                @click=${() => master.toggleGlobalBypass()}
              >
                <span class="led"></span> ${bypassed ? 'BYPASS' : 'ACTIVE'}
              </button>
            `;
          })}

          <button
            id="panicBtn"
            type="button"
            class="btn btn-ghost btn-sm"
            title="Clear delay/reverb buffers"
            @click=${() => actions.panic()}
          >PANIC</button>
        </div>
      </div>

      <div id="benchSourcePanels" class="bench-source-panels">
        ${sourcePanelsView({
          sources,
          samplesSignal: project.samples,
          actions,
          includeTestSignals: true,
        })}
      </div>
    </section>
  `;
};
