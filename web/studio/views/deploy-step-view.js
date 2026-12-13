/**
 * Fine-Grained Signals + `lit-html` view for Studio Step 4: C674x Build & REPORT.md Gate,
 * Zoom MS Plus Pedal Manager, and Mandatory SAFETY.md Anti-Bricking Modal.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { setInnerHtml } from '../../js/views/paint-directive.js';
import { watch } from '../../js/views/signal-directives.js';

export const deployStepView = ({ stores, actions }) => {
  const { nav, build, pedal, project } = stores;

  return html`
    <section
      id="step-deploy"
      class=${watch(() => `step-view${nav.activeStep.value === 'deploy' ? ' active' : ''}`)}
    >
      ${watch(() => {
        if (!pedal.serverlessMode.value) return null;
        const rawSlug =
          project.slug.value ||
          (project.name.value.trim() || 'custom_fx').toLowerCase().replace(/[^a-z0-9_-]+/g, '') ||
          'custom_fx';
        return html`
          <div class="step-centered" style="margin-bottom:14px;">
            <div class="studio-card">
              <div class="card-head">
                <h2>Export for Hardware Build (Serverless Mode)</h2>
                <span class="status-pill ok">Browser WASM</span>
              </div>
              <p class="muted" style="font-size:12.5px;line-height:1.55;margin:6px 0 12px;">
                Browser Studio compiles and auditions Faust in WebAssembly, but final TI TMS320C674x
                <code>.ZD2</code> binary compilation requires the native TI C6000 compiler locally.
                Download your effect files and build/install with <code>zoom-faust-fx</code>:
              </p>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
                <button
                  id="exportDspBtn"
                  type="button"
                  class="btn btn-primary btn-sm"
                  @click=${() => actions.downloadDspFile()}
                >⬇ Download ${rawSlug}.dsp</button>
                <button
                  id="exportIconsBtn"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  @click=${() => actions.downloadIconPngs()}
                >⬇ Download Icon PNGs (72×97 &amp; 102×128)</button>
              </div>
              <pre class="mono" style="background:#0b0e14;color:#d6e4f0;padding:10px 12px;border-radius:6px;font-size:12px;overflow-x:auto;margin:0;">mkdir -p effects/${rawSlug} &amp;&amp; mv ${rawSlug}.dsp icon_*.png effects/${rawSlug}/
zoom-faust-fx build ${rawSlug}
zoom-faust-fx check ${rawSlug}
zoom-faust-fx pedal install ${rawSlug} --dry-run</pre>
            </div>
          </div>
        `;
      })}

      <div class=${watch(() => `step-split-deploy${pedal.serverlessMode.value ? ' hidden' : ''}`)}>
        ${watch(() => {
          const gateCls = build.gateCls.value;
          const gateText = build.gateText.value;
          const building = build.building.value;
          const stages = build.stages.value;
          const curJob = build.job.value;
          const artifacts = curJob?.artifacts || [];
          const reportHtml = build.reportHtml.value;

          return html`
            <div class="studio-card">
              <div class="card-head">
                <h2>C674x Build &amp; REPORT.md Gate</h2>
                <div class="card-actions">
                  <span
                    id="buildGateBadge"
                    class="status-pill${gateCls ? ` ${gateCls}` : ''}"
                  >${gateText}</span>
                  <button
                    id="buildBtn"
                    type="button"
                    class="btn btn-primary btn-sm"
                    ?disabled=${building}
                    @click=${() => actions.startBuild()}
                  >⚙ Build .ZD2 / .ZIC</button>
                </div>
              </div>

              <div id="stageList" class="stage-list mono">
                ${stages.map((line) => html`<div>${line}</div>`)}
              </div>

              <div id="artifactLinks" class="artifact-links">
                ${artifacts.map((fname) => html`
                  <a
                    href="/api/build/${curJob.build_id}/artifacts/${encodeURIComponent(fname)}"
                    class="btn btn-ghost btn-sm"
                    download=${fname}
                  >⬇ ${fname}</a>
                `)}
              </div>

              <div
                id="reportViewer"
                class="parsed-report-box"
                style="flex:1;min-height:240px;"
                ${setInnerHtml(reportHtml)}
              ></div>

              <div class="step-footer">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  data-goto-step="package"
                  @click=${() => nav.setStep('package')}
                >← Back to Package &amp; Icon</button>
                <button
                  id="viewAsmShortcutBtn"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  @click=${() => nav.inspectAsmShortcut()}
                >Inspect C674x Asm →</button>
              </div>
            </div>
          `;
        })}

        ${watch(() => {
          const pedalUi = pedal.uiModel.value;
          const midiPortBadge = pedal.midiPortBadge.value;
          const transportMode = pedal.transportMode.value;
          const logList = pedal.logs.value;

          return html`
            <div class="studio-card">
              <div class="card-head">
                <h2>Zoom MS Plus Pedal (SAFETY.md)</h2>
                <span
                  id="autosaveBadge"
                  class="status-pill${pedalUi.autosaveCls ? ` ${pedalUi.autosaveCls}` : ''}"
                >${pedalUi.autosaveText}</span>
              </div>

              <div class="transport-row">
                <label style="font-size:11.5px;color:#9aa8be;">MIDI Transport:</label>
                <select
                  id="midiTransportSelect"
                  class="select-input"
                  style="font-size:11.5px;padding:4px 8px;"
                  .value=${transportMode}
                  @change=${(e) => actions.setMidiTransport(e.target.value)}
                >
                  <option value="auto">Auto (Direct USB-MIDI / Web MIDI)</option>
                  <option value="direct">Direct USB-MIDI (Host mido/rtmidi)</option>
                  <option value="webmidi">Browser Web MIDI (Chrome/Edge)</option>
                </select>
                <span
                  id="midiPortBadge"
                  class="status-pill${midiPortBadge.cls ? ` ${midiPortBadge.cls}` : ''}"
                  style="font-size:10.5px;"
                >${midiPortBadge.text}</span>
              </div>

              <div class="pedal-actions">
                <button
                  id="webMidiBtn"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  style=${pedalUi.showWebMidiBtn ? '' : 'display:none'}
                  @click=${() => actions.openWebMidi()}
                >1. Open Web MIDI</button>
                <button
                  id="safeConnectBtn"
                  type="button"
                  class="btn btn-primary btn-sm"
                  @click=${() => actions.connectPedal()}
                >2. Safe Connect</button>
                <button
                  id="backupBtn"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  ?disabled=${pedalUi.backupDisabled}
                  @click=${() => actions.backupPedal()}
                >3. Backup Pedal</button>
                <button
                  id="installBtn"
                  type="button"
                  class="btn btn-primary btn-sm"
                  ?disabled=${pedalUi.installDisabled}
                  @click=${() => actions.requestPedalInstall()}
                >4. Install .ZD2…</button>
                <button
                  id="uninstallBtn"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  ?disabled=${pedalUi.uninstallDisabled}
                  @click=${() => actions.requestPedalUninstall()}
                >Uninstall…</button>
                <button
                  id="rescueBtn"
                  type="button"
                  class="btn btn-danger btn-sm"
                  @click=${() => actions.rescuePedal()}
                >Rescue</button>
              </div>

              <div id="pedalLog" class="pedal-log mono" style="flex:1;min-height:260px;">
                ${logList.map((entry) => {
                  const color =
                    entry.level === 'error'
                      ? 'color:#ff94a0'
                      : entry.level === 'warning'
                      ? 'color:#f6c453'
                      : '';
                  return html`<div style=${color}>[${entry.level}] ${entry.message}</div>`;
                })}
              </div>
            </div>
          `;
        })}
      </div>
    </section>
  `;
};

export const confirmModalView = ({ stores, actions }) => {
  const { pedal } = stores;

  return watch(() => {
    const modal = pedal.confirmModal.value;
    const chk = modal.checklist;
    const canConfirm = pedal.modalCanConfirm.value;

    return html`
      <div
        id="confirmModal"
        class="modal-backdrop${modal.open ? '' : ' hidden'}"
        role="dialog"
        aria-modal="true"
      >
        <div class="modal-card">
          <h2 id="modalTitle">${modal.title}</h2>
          <div id="modalDetails" class="modal-details mono">${modal.detailsText}</div>
          <div class="checklist-box">
            <p class="checklist-title">Mandatory Anti-Bricking Checklist (SAFETY.md):</p>
            <label class="check-item">
              <input
                type="checkbox"
                class="safety-check"
                id="chkAutosave"
                .checked=${chk.autosave_off_confirmed}
                @change=${(e) =>
                  pedal.toggleModalCheck('autosave_off_confirmed', e.target.checked)}
              />
              <span>Autosave is confirmed <strong>OFF</strong> via pedal ACK.</span>
            </label>
            <label class="check-item">
              <input
                type="checkbox"
                class="safety-check"
                id="chkBackup"
                .checked=${chk.backup_confirmed}
                @change=${(e) => pedal.toggleModalCheck('backup_confirmed', e.target.checked)}
              />
              <span>A current session backup of <code>FLST_SEQ.ZT2</code> and effects exists.</span>
            </label>
            <label class="check-item">
              <input
                type="checkbox"
                class="safety-check"
                id="chkUnsaved"
                .checked=${chk.unsaved_patch_only_confirmed}
                @change=${(e) =>
                  pedal.toggleModalCheck('unsaved_patch_only_confirmed', e.target.checked)}
              />
              <span>I will test experimental effects ONLY in the unsaved current patch and never save them to a patch slot.</span>
            </label>
            <label class="check-item">
              <input
                type="checkbox"
                class="safety-check"
                id="chkNoPower"
                .checked=${chk.no_power_cycle_confirmed}
                @change=${(e) =>
                  pedal.toggleModalCheck('no_power_cycle_confirmed', e.target.checked)}
              />
              <span>If a transfer hangs or fails, I will <strong>NOT power-cycle</strong> the pedal and will run Rescue first.</span>
            </label>
          </div>
          <div class="modal-actions">
            <button
              id="modalCancelBtn"
              type="button"
              class="btn btn-ghost"
              @click=${() => pedal.closeConfirmModal()}
            >Cancel</button>
            <button
              id="modalConfirmBtn"
              type="button"
              class="btn btn-primary"
              ?disabled=${!canConfirm}
              @click=${() => actions.executePedalMutation()}
            >Confirm &amp; Execute</button>
          </div>
        </div>
      </div>
    `;
  });
};
