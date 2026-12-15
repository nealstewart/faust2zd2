/**
 * Shared Fine-Grained Signals + `lit-html` Multi-Source Audition Views
 * (`sourceTabsView`, `quickAudioStatusPillsView`, `sourcePanelsView`, `sourceBarView`),
 * reused across both WebAssembly Auditioner and Studio IDE.
 *
 * Each panel (`sample`, `synth`, `drums`, `mic`, `signals`) and 30 fps playhead scrubber
 * is wrapped in its own `watch()` boundary so synth knob drags, drum pad flashes, or
 * sample playhead ticks update only their isolated DOM nodes.
 */

import { html, nothing } from '../../vendor/lit-html/lit-html.js';
import {
  DRUM_KIT_OPTIONS,
  DRUM_PAD_VOICES,
  DRUM_PATTERN_OPTIONS,
  KEYBOARD_NOTES,
  SOURCE_TABS,
  SYNTH_COMBO_OPTIONS,
  SYNTH_PATTERN_OPTIONS,
  SYNTH_VOICE_OPTIONS,
} from '../core/constants.js';
import { miniKnobView } from './knob-view.js';
import { synthDrumBalanceView, tempoBoxView } from './master-controls-view.js';
import { watch } from './signal-directives.js';

function getTabLayerState(tabId, sources, actions) {
  if (tabId === 'synth') {
    const tr = sources.synth.transportLabels.value;
    return {
      running: tr.running,
      id: 'quickSynthToggle',
      title: 'Toggle Test Synth layer (phase-locked with 808/909 Beat)',
      toggle: actions ? () => actions.toggleSynth() : null,
      liveTone: 'green',
    };
  }
  if (tabId === 'drums') {
    const tr = sources.drums.transportLabels.value;
    return {
      running: tr.running,
      id: 'quickDrumToggle',
      title: 'Toggle 808/909 Beat layer (phase-locked with Test Synth)',
      toggle: actions ? () => actions.toggleDrums() : null,
      liveTone: 'green',
    };
  }
  if (tabId === 'sample') {
    return {
      running: sources.sample.playing.value,
      id: 'quickSampleToggle',
      title: 'Play or pause Dry Sample layer',
      toggle: actions ? () => actions.toggleSample() : null,
      liveTone: 'green',
    };
  }
  if (tabId === 'mic') {
    return {
      running: sources.mic.active.value,
      id: 'quickMicToggle',
      title: 'Enable or stop Live Mic / Guitar input (opt-in)',
      toggle: actions ? () => actions.toggleMic() : null,
      liveTone: 'live',
    };
  }
  return { running: false, id: null, title: '', toggle: null, liveTone: 'green' };
}

export const sourceTabsView = ({
  tabs = SOURCE_TABS,
  sources,
  actions = null,
  onSelectTab = null,
}) => watch(() => {
  const activeTab = sources.activeTab.value;
  return html`
    <div class="source-tabs" role="tablist">
      ${tabs.map((tab) => {
        const layer = getTabLayerState(tab.id, sources, actions);
        const isActive = activeTab === tab.id;
        return html`
          <div class="source-tab-chip${isActive ? ' active' : ''}${layer.running ? ' running' : ''}">
            <button
              type="button"
              class="tab-btn${isActive ? ' active' : ''}"
              data-source=${tab.id}
              @click=${() => {
                if (onSelectTab) onSelectTab(tab.id, isActive);
                else sources.setActiveTab(tab.id);
              }}
            >
              ${!layer.toggle && layer.running ? html`<span class="layer-dot ${layer.liveTone}"></span>` : null}
              <span class="tab-label-full">${tab.label}</span>
              <span class="tab-label-short">${tab.shortLabel || tab.label}</span>
            </button>
            ${layer.toggle
              ? html`
                  <button
                    id=${layer.id}
                    type="button"
                    class="tab-layer-toggle${layer.running ? ` running ${layer.liveTone}` : ''}"
                    title=${layer.title}
                    aria-pressed=${String(layer.running)}
                    @click=${(e) => {
                      e.stopPropagation();
                      layer.toggle();
                    }}
                  >
                    <span class="layer-dot ${layer.liveTone}"></span>
                    ${layer.running ? '■' : '▶'}
                  </button>
                `
              : null}
          </div>
        `;
      })}
    </div>
  `;
});

export const quickAudioStatusPillsView = ({ telemetry, sources, actions }) => html`
  <div class="audio-status">
    ${watch(() => {
      const tr = sources.synth.transportLabels.value;
      return html`
        <button
          id="quickSynthToggle"
          type="button"
          class="status-pill status-pill-btn layer-pill${tr.running ? ' running' : ''}"
          title="Toggle Test Synth (can run together with 808/909 Beat)"
          @click=${() => actions.toggleSynth()}
        >${tr.pillText}</button>
      `;
    })}
    ${watch(() => {
      const tr = sources.drums.transportLabels.value;
      return html`
        <button
          id="quickDrumToggle"
          type="button"
          class="status-pill status-pill-btn layer-pill${tr.running ? ' running' : ''}"
          title="Toggle 808/909 Beat (phase-locked to Test Synth)"
          @click=${() => actions.toggleDrums()}
        >${tr.pillText}</button>
      `;
    })}
    ${watch(() => {
      const pill = telemetry.audioPill.value;
      return html`
        <button
          id="audioCtxState"
          type="button"
          class="status-pill status-pill-btn${pill.cls ? ` ${pill.cls}` : ''}"
          title="Tap to start or resume audio"
          @click=${() => actions.ensureAudio()}
        >${pill.text}</button>
      `;
    })}
  </div>
`;

export const sourcePanelsView = ({
  sources,
  samplesSignal,
  actions,
  includeTestSignals = false,
  showGrooveTransport = true,
}) => {
  const { synth, drums, sample, mic } = sources;

  return html`
    <!-- Sample / File Player (30 fps scrub/time isolated to leaf watch() slots) -->
    ${watch(() => {
      const isActive = sources.activeTab.value === 'sample';
      const samples = samplesSignal.value || [];
      const selectedUrl = sample.selectedUrl.value;
      const customName = sample.customFileName.value;
      const isPlaying = sample.playing.value;
      const isLoop = sample.loop.value;

      return html`
        <div id="panel-sample" class="source-panel${isActive ? ' active' : ''}">
          <select
            id="sampleSelect"
            class="select-input"
            .value=${selectedUrl}
            @change=${(e) => actions.selectSample(e.target.value)}
          >
            ${samples.length === 0 && !customName
              ? html`<option value="__custom__">No bundled samples — click + Load Audio</option>`
              : samples.map((smp) => html`
                  <option value=${smp.url} .selected=${selectedUrl === smp.url}>${smp.label}</option>
                `)}
            ${customName
              ? html`<option value="__custom__" .selected=${selectedUrl === '__custom__'}>📁 ${customName}</option>`
              : null}
          </select>

          <button
            id="playSampleBtn"
            type="button"
            class="btn btn-primary"
            @click=${() => actions.toggleSample()}
          >${isPlaying ? '⏸ Pause' : '▶ Play'}</button>

          <button
            id="loopSampleBtn"
            type="button"
            class="btn btn-toggle${isLoop ? ' active' : ''}"
            title="Loop playback"
            @click=${() => sample.toggleLoop()}
          >↻ Loop</button>

          <div class="scrub-wrap">
            <input
              id="scrubSlider"
              type="range"
              min="0"
              max="1000"
              .value=${watch(() => String(sample.scrubModel.value.scrubVal))}
              @input=${(e) => actions.scrubSample(Number(e.target.value) / 1000)}
            />
            <span id="timeDisplay" class="mono time-label">${watch(() => sample.scrubModel.value.timeText)}</span>
          </div>

          <label class="btn btn-ghost file-upload-btn" title="Load a local WAV/MP3/OGG/FLAC file">
            + Load Audio
            <input
              id="fileInput"
              type="file"
              accept="audio/*"
              hidden
              @change=${(e) => {
                const file = e.target.files?.[0];
                if (file) actions.loadLocalAudio(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      `;
    })}

    <!-- Test Synth (TB-303 Acid Sequencer & Keyboard) -->
    ${watch(() => {
      const isActive = sources.activeTab.value === 'sample' ? false : sources.activeTab.value === 'synth';
      const isPlaying = synth.playing.value;
      const extrasOpen = synth.extrasOpen.value;
      const curVoice = synth.voice.value;
      const curPattern = synth.pattern.value;
      const activeCombo = synth.activeComboId.value;
      const comboMenuOpen = synth.comboMenuOpen.value;
      const tr = synth.transportLabels.value;
      const pressedMap = synth.pressedKeys.value;

      return html`
        <div id="panel-synth" class="source-panel${isActive ? ' active' : ''}">
          <div class="synth-primary">
            ${showGrooveTransport
              ? html`
                  <button
                    id="autoRiffBtn"
                    type="button"
                    class="btn ${isPlaying ? 'btn-toggle active' : 'btn-primary'}"
                    @click=${() => actions.toggleSynth()}
                  >${tr.mainText}</button>
                `
              : null}
            <button
              id="acidRandBtn"
              type="button"
              class="btn btn-ghost btn-sm"
              title="Generate a new random 16-step acid bassline"
              @click=${() => actions.randomizeSynth()}
            >🎲</button>
            <button
              id="toggleSynthExtrasBtn"
              type="button"
              class="btn btn-sm mobile-only ${extrasOpen ? 'btn-toggle active' : 'btn-ghost'}"
              aria-expanded=${String(extrasOpen)}
              title="Show/hide synth voice, filter &amp; keyboard"
              @click=${() => synth.toggleExtras()}
            >${extrasOpen ? 'Tone ▴' : 'Tone ▾'}</button>
          </div>

          <div id="synthExtras" class="synth-extras${extrasOpen ? ' open' : ''}">
            <div
              class="synth-selects synth-combo-anchor"
              @keydown=${(e) => {
                if (e.key === 'Escape' && comboMenuOpen) synth.setComboMenuOpen(false);
              }}
            >
              <div
                class="synth-split-select${comboMenuOpen ? ' combo-menu-open' : ''}"
                role="group"
                aria-label="Synth Voice, Pattern, and Curated Combos"
              >
                <div class="synth-seg synth-seg-voice">
                  <span class="synth-seg-title">VOICE</span>
                  <select
                    id="synthVoiceSelect"
                    class="synth-seg-select"
                    aria-label="Synth Voice (Timbre)"
                    title="Voice (Timbre) — tap to swap instrument"
                    .value=${curVoice}
                    @change=${(e) => synth.setParam({ voice: e.target.value })}
                  >
                    ${SYNTH_VOICE_OPTIONS.map((opt) => html`
                      <option value=${opt.id} .selected=${curVoice === opt.id}>${opt.label}</option>
                    `)}
                  </select>
                </div>

                <div class="synth-seg synth-seg-pattern">
                  <span class="synth-seg-title">PATTERN</span>
                  <select
                    id="acidPatternSelect"
                    class="synth-seg-select"
                    aria-label="Synth Pattern (Sequence)"
                    title="Pattern (Notes &amp; Rhythm) — tap to swap sequence"
                    .value=${curPattern}
                    @change=${(e) => actions.changeSynthPattern(e.target.value)}
                  >
                    ${SYNTH_PATTERN_OPTIONS.map((opt) => html`
                      <option value=${opt.id} .selected=${curPattern === opt.id}>${opt.label}</option>
                    `)}
                  </select>
                </div>

                <button
                  id="synthComboBtn"
                  type="button"
                  class="synth-seg-combo${activeCombo !== '__custom__' ? ' matched' : ''}${comboMenuOpen ? ' open' : ''}"
                  aria-haspopup="listbox"
                  aria-expanded=${String(comboMenuOpen)}
                  title="Pick both Voice + Pattern together"
                  @click=${() => synth.toggleComboMenuOpen()}
                >
                  <span class="synth-seg-title">BOTH</span>
                  <span class="synth-seg-combo-glyph" aria-hidden="true">${comboMenuOpen ? '★▴' : '★▾'}</span>
                </button>
              </div>

              ${comboMenuOpen
                ? html`
                    <div
                      class="synth-combo-backdrop"
                      aria-hidden="true"
                      @click=${() => synth.setComboMenuOpen(false)}
                    ></div>
                    <div
                      id="synthComboPopover"
                      class="synth-combo-popover"
                      role="listbox"
                      aria-label="Pick Voice and Pattern together"
                    >
                      <div class="synth-combo-list">
                        ${SYNTH_COMBO_OPTIONS.map((opt) => {
                          const vLabel = SYNTH_VOICE_OPTIONS.find((v) => v.id === opt.voice)?.label || opt.voice;
                          const pLabel = SYNTH_PATTERN_OPTIONS.find((p) => p.id === opt.pattern)?.label || opt.pattern;
                          const isSelected = activeCombo === opt.id;
                          return html`
                            <button
                              type="button"
                              role="option"
                              aria-selected=${String(isSelected)}
                              class="synth-combo-row${isSelected ? ' active' : ''}"
                              data-combo-id=${opt.id}
                              @click=${() => actions.changeSynthCombo(opt.id)}
                            >
                              <span class="synth-combo-cell synth-combo-voice">${vLabel}</span>
                              <span class="synth-combo-cell synth-combo-pattern">${pLabel}</span>
                            </button>
                          `;
                        })}
                      </div>
                    </div>
                  `
                : null}
            </div>

            <div class="synth-knobs-group">
              ${watch(() => miniKnobView({
                id: 'acidCutoffSlider',
                label: 'CUT',
                title: 'Filter Cutoff (works on all voices)',
                value: synth.cutoff.value,
                defaultValue: 38,
                onChange: (v) => synth.setParam({ cutoff: v }),
              }))}
              ${watch(() => miniKnobView({
                id: 'acidResSlider',
                label: 'RES',
                title: 'Filter Resonance (works on all voices)',
                value: synth.resonance.value,
                defaultValue: 72,
                onChange: (v) => synth.setParam({ resonance: v }),
              }))}
              <span id="acidEnvGroup" class="acid-env-group">
                ${watch(() => miniKnobView({
                  id: 'acidFltEnvSlider',
                  label: 'F.ENV',
                  title: 'Filter Envelope Depth & Decay',
                  value: synth.fltEnv.value,
                  defaultValue: 55,
                  onChange: (v) => synth.setParam({ fltEnv: v }),
                }))}
                ${watch(() => miniKnobView({
                  id: 'acidAmpEnvSlider',
                  label: 'A.ENV',
                  title: 'Amp Envelope Gate & Release',
                  value: synth.ampEnv.value,
                  defaultValue: 55,
                  onChange: (v) => synth.setParam({ ampEnv: v }),
                }))}
              </span>
            </div>

            <div id="miniKeyboard" class="mini-keyboard" title="Click keys or use Renoise keys (Z-M = C3-B3, Q-I = C4-C5)">
              ${KEYBOARD_NOTES.map((n) => {
                const pressed = Boolean(pressedMap[n.key]);
                return html`
                  <button
                    type="button"
                    class="key-btn${n.black ? ' black' : ''}${pressed ? ' pressed' : ''}"
                    data-key=${n.key}
                    title="${n.note} (${n.key.toUpperCase()})"
                    @pointerdown=${(e) => {
                      e.preventDefault();
                      synth.setKeyPressed(n.key, true);
                      actions.triggerSynthNote(n.freq);
                    }}
                    @pointerup=${() => synth.setKeyPressed(n.key, false)}
                    @pointercancel=${() => synth.setKeyPressed(n.key, false)}
                    @pointerleave=${() => {
                      if (pressed) synth.setKeyPressed(n.key, false);
                    }}
                  >${n.key.toUpperCase()}</button>
                `;
              })}
            </div>
          </div>
        </div>
      `;
    })}

    <!-- 808 / 909 Techno & Electro Drum Machine -->
    ${watch(() => {
      const isActive = sources.activeTab.value === 'drums';
      const isPlaying = drums.playing.value;
      const curKit = drums.kit.value;
      const curPattern = drums.pattern.value;
      const tr = drums.transportLabels.value;

      return html`
        <div id="panel-drums" class="source-panel${isActive ? ' active' : ''}">
          <div class="synth-primary">
            ${showGrooveTransport
              ? html`
                  <button
                    id="drumPlayBtn"
                    type="button"
                    class="btn ${isPlaying ? 'btn-toggle active' : 'btn-primary'}"
                    @click=${() => actions.toggleDrums()}
                  >${tr.mainText}</button>
                `
              : null}
            <button
              id="drumRandBtn"
              type="button"
              class="btn btn-ghost btn-sm"
              title="Generate a new random 16-step techno/electro beat"
              @click=${() => actions.randomizeDrums()}
            >🎲</button>
          </div>

          <div class="synth-extras open">
            <div class="synth-selects">
              <select
                id="drumKitSelect"
                class="select-input"
                title="Drum machine kit"
                .value=${curKit}
                @change=${(e) => drums.selectKit(e.target.value)}
              >
                ${DRUM_KIT_OPTIONS.map((opt) => html`
                  <option value=${opt.id} .selected=${curKit === opt.id}>${opt.label}</option>
                `)}
              </select>

              <select
                id="drumPatternSelect"
                class="select-input"
                title="16-step drum pattern (synced to toolbar BPM)"
                .value=${curPattern}
                @change=${(e) => actions.changeDrumPattern(e.target.value)}
              >
                ${DRUM_PATTERN_OPTIONS.map((opt) => html`
                  <option value=${opt.id} .selected=${curPattern === opt.id}>${opt.label}</option>
                `)}
              </select>
            </div>

            <div class="synth-knobs-group">
              ${watch(() => miniKnobView({
                id: 'drumSwingSlider',
                label: 'SWING',
                title: '16th-note groove swing',
                value: drums.swing.value,
                defaultValue: 14,
                onChange: (v) => drums.setParam({ swing: v }),
              }))}
              ${watch(() => miniKnobView({
                id: 'drumDecaySlider',
                label: 'DECAY',
                title: 'Kick tail & open hi-hat decay',
                value: drums.decay.value,
                defaultValue: 50,
                onChange: (v) => drums.setParam({ decay: v }),
              }))}
              ${watch(() => miniKnobView({
                id: 'drumToneSlider',
                label: 'TONE',
                title: 'Snare snap & cymbal brightness',
                value: drums.tone.value,
                defaultValue: 60,
                onChange: (v) => drums.setParam({ tone: v }),
              }))}
              ${watch(() => miniKnobView({
                id: 'drumLevelSlider',
                label: 'LVL',
                title: 'Drum mix level (balance against Test Synth)',
                value: drums.level.value,
                defaultValue: 80,
                onChange: (v) => drums.setParam({ level: v }),
              }))}
            </div>

            ${watch(() => {
              const hitMap = drums.hitVoices.value;
              return html`
                <div id="drumPads" class="drum-pads" title="Click pads to audition single drum hits">
                  ${DRUM_PAD_VOICES.map((voice) => html`
                    <button
                      type="button"
                      class="drum-pad-btn${hitMap[voice] ? ' hit' : ''}"
                      data-voice=${voice}
                      @pointerdown=${(e) => {
                        e.preventDefault();
                        actions.triggerDrumPad(voice);
                      }}
                    >${voice.toUpperCase()}</button>
                  `)}
                </div>
              `;
            })}
          </div>
        </div>
      `;
    })}

    <!-- Live Mic / Interface -->
    ${watch(() => {
      const isActive = sources.activeTab.value === 'mic';
      const micActive = mic.active.value;
      const devices = mic.devices.value;
      const selDev = mic.selectedDeviceId.value;
      const statusText = mic.statusText.value;

      return html`
        <div id="panel-mic" class="source-panel${isActive ? ' active' : ''}">
          <button
            id="micEnableBtn"
            type="button"
            class="btn btn-primary"
            @click=${() => actions.toggleMic()}
          >${micActive ? '■ Stop Live Input' : '🎙 Enable Live Input'}</button>

          <select
            id="micDeviceSelect"
            class="select-input"
            ?disabled=${devices.length === 0}
            .value=${selDev}
            @change=${(e) => mic.selectDevice(e.target.value)}
          >
            ${devices.length === 0
              ? html`<option value="">Default Audio Input</option>`
              : devices.map((d) => html`
                  <option value=${d.deviceId} .selected=${selDev === d.deviceId}>${d.label}</option>
                `)}
          </select>

          <span id="micStatus" class="status-pill${micActive ? ' running' : ''}">${statusText}</span>
        </div>
      `;
    })}

    ${includeTestSignals
      ? watch(() => html`
          <!-- Diagnostic Test Signals (Studio Bench) -->
          <div id="panel-signals" class="source-panel${sources.activeTab.value === 'signals' ? ' active' : ''}">
            <button
              id="sigImpulseBtn"
              type="button"
              class="btn btn-ghost btn-sm"
              title="Fire single 1-sample Dirac impulse"
              @click=${() => actions.triggerTestSignal('impulse')}
            >⚡ Impulse</button>
            <button
              id="sigSweepBtn"
              type="button"
              class="btn btn-ghost btn-sm"
              title="2-second 20Hz–20kHz log sine sweep"
              @click=${() => actions.triggerTestSignal('sweep')}
            >〰 Sine Sweep</button>
            <button
              id="sigChordBtn"
              type="button"
              class="btn btn-ghost btn-sm"
              title="Toggle continuous guitar-calibrated chord"
              @click=${() => actions.triggerTestSignal('chord')}
            >🎵 Chord Tone</button>
            <button
              id="sigNoiseBtn"
              type="button"
              class="btn btn-ghost btn-sm"
              title="Toggle white noise burst"
              @click=${() => actions.triggerTestSignal('noise')}
            >░ White Noise</button>
            <button
              id="sigStopBtn"
              type="button"
              class="btn btn-ghost btn-sm"
              @click=${() => actions.triggerTestSignal('stop')}
            >■ Stop Signal</button>
          </div>
        `)
      : null}
  `;
};

export const sourceBarView = ({
  stores,
  actions,
  id = null,
  extraClass = '',
  tabs = SOURCE_TABS,
  samplesSignal = null,
  includeTestSignals = false,
  compactSignal = null,
  onToggleCompact = null,
}) => {
  const resolvedSamples = samplesSignal || stores.catalog?.samples;
  const onSelectTab = compactSignal && onToggleCompact
    ? (tabId, wasActive) => {
        const isCompact = compactSignal.value;
        if (isCompact) {
          stores.sources.setActiveTab(tabId);
          onToggleCompact(false);
        } else if (wasActive) {
          onToggleCompact(true);
        } else {
          stores.sources.setActiveTab(tabId);
        }
      }
    : null;

  const ui = stores.ui;
  const useMobileSourceDrawer = !compactSignal && Boolean(ui);

  return html`
    <section
      id=${id || nothing}
      class=${compactSignal
        ? watch(() => `source-bar${extraClass ? ` ${extraClass}` : ''}${compactSignal.value ? ' compact' : ''}`)
        : useMobileSourceDrawer
          ? watch(
              () =>
                `source-bar${extraClass ? ` ${extraClass}` : ''}${ui.sourceDrawerOpen.value ? ' mobile-source-open' : ''}`
            )
          : `source-bar${extraClass ? ` ${extraClass}` : ''}`}
    >
      <div class="source-bar-top">
        <div class="transport-cluster">
          ${watch(() => {
            const mp = stores.sources.masterPauseModel.value;
            return html`
              <button
                id="masterPauseBtn"
                type="button"
                class="btn btn-master-pause${mp.cls ? ` ${mp.cls}` : ''}"
                title="Play, pause, or resume active audio sources (Synth, 808/909 Drums, Sample)"
                @click=${() => actions.toggleMasterPause()}
              >
                ${mp.text}
              </button>
            `;
          })}
          ${tempoBoxView({ tempo: stores.tempo })}
          ${useMobileSourceDrawer
            ? watch(() => {
                const open = ui.sourceDrawerOpen.value;
                return html`
                  <button
                    id="mobileSourceToggleBtn"
                    type="button"
                    class="btn btn-sm mobile-only ${open ? 'btn-toggle active' : 'btn-ghost'}"
                    aria-expanded=${String(open)}
                    title="Show or hide active source controls"
                    @click=${() => ui.toggleSourceDrawerOpen()}
                  >${open ? 'Source ▴' : 'Source ▾'}</button>
                `;
              })
            : null}
        </div>

        ${sourceTabsView({ tabs, sources: stores.sources, actions, onSelectTab })}

        <div class="source-bar-right">
          ${synthDrumBalanceView({ master: stores.master, showValueReadouts: !compactSignal })}
          ${watch(() => {
            const pill = stores.telemetry.audioPill.value;
            return html`
              <button
                id="audioCtxState"
                type="button"
                class="status-pill status-pill-btn${pill.cls ? ` ${pill.cls}` : ''}"
                title="Audio engine status (tap to resume if suspended)"
                @click=${() => actions.ensureAudio()}
              >${pill.text}</button>
            `;
          })}
          ${compactSignal && onToggleCompact
            ? watch(() => {
                const isCompact = compactSignal.value;
                return html`
                  <button
                    id="toggleBenchPanelBtn"
                    type="button"
                    class="btn btn-ghost btn-sm"
                    title=${isCompact ? 'Expand active audio source controls' : 'Collapse audio source controls'}
                    aria-expanded=${String(!isCompact)}
                    @click=${() => onToggleCompact(!isCompact)}
                  >${isCompact ? '▾ Source' : '▴ Hide'}</button>
                `;
              })
            : null}
        </div>
      </div>
      <div id="benchSourcePanels" class="bench-source-panels">
        ${sourcePanelsView({
          sources: stores.sources,
          samplesSignal: resolvedSamples,
          actions,
          includeTestSignals,
          showGrooveTransport: false,
        })}
      </div>
    </section>
  `;
};
