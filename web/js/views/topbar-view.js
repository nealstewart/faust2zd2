/**
 * Fine-Grained Signals + `lit-html` view for the Auditioner Top Header,
 * 60 Hz LCD Oscilloscope/FFT (`paintSignal`), Master Gain/Mix/Balance Sliders,
 * 60 Hz Peak Meters (`meterPairView` + `watch`), and Global Bypass / Panic.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { drawAuditionerScope, drawStudioScope } from '../visualizers/scope.js';
import {
  colorPeakMeterStyle,
  masterSlidersView,
  meterPairView,
  scaleXMeterStyle,
} from './master-controls-view.js';
import { paintSignal, watch } from './signal-directives.js';

export const topbarView = ({
  stores,
  actions,
  activeApp = 'auditioner',
  subtitle = 'WASM Pedalboard · 44.1 kHz / 16-sample blocks',
  showHealthLatch = false,
  bypassBtnId = 'globalBypassBtn',
}) => {
  const { telemetry, master, ui } = stores;
  const isStudio = activeApp === 'studio';

  return watch(() => {
    const masterOpen = ui ? ui.masterOpen.value : false;
    const bypassed = master.globalBypass.value;
    const site = !isStudio ? (stores.catalog?.data?.value?.site || null) : null;
    const isPackMode = site?.mode === 'pack';
    const brandLogo = (isPackMode && site?.logo) || 'FX';
    const brandTitle = (isPackMode && site?.title) || 'faust2zd2';
    const brandSubtitle = (isPackMode && site?.subtitle) || subtitle;
    const packLinks = isPackMode && Array.isArray(site?.links) && site.links.length
      ? site.links
      : [{ label: 'Built with faust2zd2', href: 'https://nealstewart.github.io/faust2zd2/', title: 'Built with faust2zd2' }];

    if (isPackMode && typeof document !== 'undefined' && site?.title) {
      const targetTitle = `${site.title} — WebAssembly Pedalboard Auditioner`;
      if (document.title !== targetTitle) document.title = targetTitle;
    }

    return html`
      <header class="topbar${masterOpen ? ' master-open' : ''}${isStudio ? ' studio-topbar' : ''}">
        <div class="topbar-head">
          <div class="brand">
            <div class="brand-logo">${brandLogo}</div>
            <div>
              <div class="brand-title-row">
                <h1>${brandTitle}</h1>
                <nav class="app-nav" aria-label="${isPackMode ? 'Project Links' : 'Workspace Switcher'}">
                  ${isPackMode
                    ? packLinks.map(
                        (link) => html`
                          <a
                            class="nav-ref-link"
                            href=${link.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            title=${link.title || link.label}
                          >${link.label}</a>
                        `
                      )
                    : html`
                        <a
                          class="nav-ref-link${activeApp === 'auditioner' ? ' active' : ''}"
                          href="./index.html"
                          aria-current=${activeApp === 'auditioner' ? 'page' : 'false'}
                          title="WebAssembly Pedalboard Auditioner"
                        >Auditioner</a>
                        <a
                          class="nav-ref-link${activeApp === 'studio' ? ' active' : ''}"
                          href="./studio.html"
                          aria-current=${activeApp === 'studio' ? 'page' : 'false'}
                          title="Browser Faust DSP Studio"
                        >Studio</a>
                        <a
                          class="nav-ref-link${activeApp === 'reference' ? ' active' : ''}"
                          href="./reference.html"
                          aria-current=${activeApp === 'reference' ? 'page' : 'false'}
                          title="Supported &amp; unsupported Faust functions on MS Plus"
                        >Reference</a>
                      `}
                </nav>
              </div>
              <div class="subtitle">${brandSubtitle}</div>
            </div>
          </div>
          ${ui
            ? html`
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
              `
            : null}
        </div>

        <div class="topbar-audio-cluster">
          <div
            class="scope-box mobile-collapsible"
            id="scopeBox"
            title="Click to switch Oscilloscope / Spectrum"
            @click=${() => telemetry.toggleScopeMode()}
          >
            <canvas
              id="scopeCanvas"
              width="136"
              height="30"
              ${isStudio
                ? paintSignal(drawStudioScope, () => ({
                    mode: telemetry.scopeMode.value,
                    running: telemetry.isRunning.value,
                    globalBypass: master.globalBypass.value,
                    tick: telemetry.scopeTick.value,
                    timeData: telemetry.timeData.value,
                    freqData: telemetry.freqData.value,
                  }))
                : paintSignal(drawAuditionerScope, () => ({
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
              getStyleL: () =>
                isStudio ? colorPeakMeterStyle(telemetry.rawPeaks.value[0]) : scaleXMeterStyle(telemetry.meters.value[0]),
              getStyleR: () =>
                isStudio ? colorPeakMeterStyle(telemetry.rawPeaks.value[1]) : scaleXMeterStyle(telemetry.meters.value[1]),
            })}

            ${masterSlidersView({
              master,
              showBalance: false,
              showValueReadouts: !isStudio,
            })}

            ${meterPairView({
              tag: 'OUT',
              title: 'Output Peak L/R',
              idL: 'meterOutL',
              idR: 'meterOutR',
              getStyleL: () =>
                isStudio ? colorPeakMeterStyle(telemetry.rawPeaks.value[2]) : scaleXMeterStyle(telemetry.meters.value[2]),
              getStyleR: () =>
                isStudio ? colorPeakMeterStyle(telemetry.rawPeaks.value[3]) : scaleXMeterStyle(telemetry.meters.value[3]),
            })}

            ${showHealthLatch
              ? watch(() => {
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
                })
              : null}

            <button
              id=${bypassBtnId}
              type="button"
              class="btn btn-sm btn-bypass${bypassed ? ' bypassed' : ''}"
              title="Global Bypass (Space)"
              @click=${() => master.toggleGlobalBypass()}
            >
              <span class="led"></span> ${bypassed ? 'BYPASS' : 'ACTIVE'}
            </button>

            <button
              id="panicBtn"
              type="button"
              class="btn btn-sm btn-ghost"
              title="Clear all delay/reverb buffers"
              @click=${() => actions.panic()}
            >PANIC</button>
          </div>
        </div>
      </header>
    `;
  });
};
