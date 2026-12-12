/**
 * Fine-Grained Signals + `lit-html` view for the Auditioner Top Header,
 * 60 Hz LCD Oscilloscope/FFT (`paintSignal`), Master Gain/Mix/Balance Sliders,
 * 60 Hz Peak Meters (`meterPairView` + `watch`), and Global Bypass / Panic.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { drawAuditionerScope } from '../visualizers/scope.js';
import {
  masterSlidersView,
  meterPairView,
  scaleXMeterStyle,
} from './master-controls-view.js';
import { paintSignal, watch } from './signal-directives.js';

export const topbarView = ({ stores, actions }) => {
  const { telemetry, master, sources, ui } = stores;

  return watch(() => {
    const masterOpen = ui.masterOpen.value;
    const bypassed = master.globalBypass.value;

    return html`
      <header class="topbar${masterOpen ? ' master-open' : ''}">
        <div class="topbar-head">
          <div class="brand">
            <div class="brand-logo">FX</div>
            <div>
              <h1>FAUST FX <span class="badge-wasm">WASM DSP</span></h1>
              <div class="subtitle">WebAssembly Pedalboard Auditioner · 44.1 kHz / 16-sample blocks</div>
            </div>
          </div>
          <div class="topbar-mobile-actions mobile-only">
            <button
              id="mobileBypassBtn"
              type="button"
              class="btn btn-sm btn-bypass${bypassed ? ' bypassed' : ''}"
              title="Global Bypass"
              @click=${() => master.toggleGlobalBypass()}
            >
              <span class="led"></span> ${bypassed ? 'BYPASS' : 'ON'}
            </button>
            <button
              id="toggleMasterBtn"
              type="button"
              class="btn btn-sm ${masterOpen ? 'btn-toggle active' : 'btn-ghost'}"
              aria-expanded=${String(masterOpen)}
              title="Show/hide mixer &amp; oscilloscope"
              @click=${() => ui.toggleMasterOpen()}
            >
              ${masterOpen ? 'Mix ▴' : 'Mix ▾'}
            </button>
          </div>
        </div>

        <div
          class="scope-box mobile-collapsible"
          title="Click to switch Oscilloscope / Spectrum"
          @click=${() => telemetry.toggleScopeMode()}
        >
          <canvas
            id="scopeCanvas"
            width="240"
            height="48"
            ${paintSignal(drawAuditionerScope, () => ({
              mode: telemetry.scopeMode.value,
              running: telemetry.isRunning.value,
              tick: telemetry.scopeTick.value,
              timeData: telemetry.timeData.value,
              freqData: telemetry.freqData.value,
            }))}
          ></canvas>
          <span id="scopeModeLabel" class="scope-label">${watch(() => telemetry.scopeMode.value.toUpperCase())}</span>
        </div>

        <div class="master-bar mobile-collapsible">
          ${meterPairView({
            tag: 'IN',
            title: 'Input Peak L/R',
            idL: 'meterInL',
            idR: 'meterInR',
            getStyleL: () => scaleXMeterStyle(telemetry.meters.value[0]),
            getStyleR: () => scaleXMeterStyle(telemetry.meters.value[1]),
          })}

          ${masterSlidersView({
            master,
            showBalance: true,
            showValueReadouts: true,
          })}

          ${meterPairView({
            tag: 'OUT',
            title: 'Output Peak L/R',
            idL: 'meterOutL',
            idR: 'meterOutR',
            getStyleL: () => scaleXMeterStyle(telemetry.meters.value[2]),
            getStyleR: () => scaleXMeterStyle(telemetry.meters.value[3]),
          })}

          ${watch(() => {
            const mp = sources.masterPauseModel.value;
            return html`
              <button
                id="masterPauseBtn"
                type="button"
                class="btn btn-master-pause${mp.cls ? ` ${mp.cls}` : ''}"
                title="Pause or resume all active audio sources (Synth, 808/909 Drums, Sample)"
                @click=${() => actions.toggleMasterPause()}
              >
                ${mp.text}
              </button>
            `;
          })}

          <button
            id="globalBypassBtn"
            type="button"
            class="btn btn-bypass${bypassed ? ' bypassed' : ''}"
            title="Global Bypass (Space)"
            @click=${() => master.toggleGlobalBypass()}
          >
            <span class="led"></span> ${bypassed ? 'BYPASSED' : 'ACTIVE'}
          </button>

          <button
            id="panicBtn"
            type="button"
            class="btn btn-ghost"
            title="Clear all delay/reverb buffers"
            @click=${() => actions.panic()}
          >PANIC</button>
        </div>
      </header>
    `;
  });
};
