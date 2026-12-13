/**
 * Shared Fine-Grained Signals + `lit-html` Master Mixer, 60 Hz Peak Meter Pairs,
 * and Global BPM/Tap-Tempo Views, reused across both WebAssembly Auditioner and Studio IDE.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { syncValue } from './paint-directive.js';
import { watch } from './signal-directives.js';

export const scaleXMeterStyle = (pct) => `transform: scaleX(${(pct * 0.01).toFixed(2)})`;

export const colorPeakMeterStyle = (peak) => {
  const pct = Math.min(100, Math.max(0, Math.pow(peak || 0, 0.55) * 100));
  const bg = peak > 0.95 ? '#ff5c72' : peak > 0.7 ? '#f6c453' : '#3ddc84';
  return `width:${pct.toFixed(1)}%;background:${bg}`;
};

/**
 * `getStyleL` and `getStyleR` are signal-reading thunks (`() => string`), bound via `watch()`
 * directly to `.meter-fill`'s `style` attribute so 60 Hz meter updates never re-render parents.
 */
export const meterPairView = ({ tag, title, idL, idR, getStyleL, getStyleR }) => html`
  <div class="meter-group" title=${title}>
    <span class="meter-tag">${tag}</span>
    <div class="meter-bars">
      <div class="meter-track"><div id=${idL} class="meter-fill" style=${watch(getStyleL)}></div></div>
      <div class="meter-track"><div id=${idR} class="meter-fill" style=${watch(getStyleR)}></div></div>
    </div>
  </div>
`;

export const synthDrumBalanceView = ({
  master,
  showValueReadouts = true,
}) => html`
  <label class="mini-slider" title="Balance between Test Synth (left) and 808/909 Drums (right); double-click to center">
    <span>SYN/DRM</span>
    <input
      id="synthDrumBalSlider"
      type="range"
      min="0"
      max="100"
      .value=${watch(() => String(master.synthDrumBalance.value))}
      @input=${(e) => master.setSynthDrumBalance(Number(e.target.value))}
      @dblclick=${() => master.resetSynthDrumBalance()}
    />
    ${showValueReadouts
      ? html`<span id="synthDrumBalVal" class="mono">${watch(master.balanceLabel)}</span>`
      : null}
  </label>
`;

export const masterSlidersView = ({
  master,
  showBalance = true,
  showValueReadouts = true,
}) => html`
  <label class="mini-slider" title="Input Gain">
    <span>IN</span>
    <input
      id="inGainSlider"
      type="range"
      min="0"
      max="200"
      .value=${watch(() => String(master.inputGainPct.value))}
      @input=${(e) => master.setInputGain(Number(e.target.value))}
    />
    ${showValueReadouts
      ? html`<span id="inGainVal" class="mono">${watch(() => `${master.inputGainPct.value}%`)}</span>`
      : null}
  </label>

  ${showBalance ? synthDrumBalanceView({ master, showValueReadouts }) : null}

  <label class="mini-slider" title="Master Wet/Dry Mix">
    <span>WET</span>
    <input
      id="masterMixSlider"
      type="range"
      min="0"
      max="100"
      .value=${watch(() => String(master.masterMixPct.value))}
      @input=${(e) => master.setMasterMix(Number(e.target.value))}
    />
    ${showValueReadouts
      ? html`<span id="masterMixVal" class="mono">${watch(() => `${master.masterMixPct.value}%`)}</span>`
      : null}
  </label>

  <label class="mini-slider" title="Master Output Level">
    <span>OUT</span>
    <input
      id="outGainSlider"
      type="range"
      min="0"
      max="150"
      .value=${watch(() => String(master.outputGainPct.value))}
      @input=${(e) => master.setOutputGain(Number(e.target.value))}
    />
    ${showValueReadouts
      ? html`<span id="outGainVal" class="mono">${watch(() => `${master.outputGainPct.value}%`)}</span>`
      : null}
  </label>
`;

export const tempoBoxView = ({ tempo }) => watch(() => html`
  <div class="bpm-box" title="Global Tempo for beat-synced effects &amp; sequencers">
    <span class="muted">BPM</span>
    <input
      id="bpmInput"
      type="number"
      class="bpm-input mono"
      min="60"
      max="200"
      ${syncValue(tempo.bpm.value)}
      @change=${(e) => tempo.setBpm(Number(e.target.value))}
    />
    <button
      id="tapTempoBtn"
      type="button"
      class="btn btn-ghost btn-sm"
      title="Tap repeatedly to set BPM"
      @click=${() => tempo.tapTempo(performance.now())}
    >TAP</button>
  </div>
`);
