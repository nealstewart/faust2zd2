/**
 * Fine-Grained Signals + `lit-html` view for Studio Step 4: C674x Build & REPORT.md Gate,
 * Zoom MS Plus Pedal Manager, and Mandatory SAFETY.md Anti-Bricking Modal.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { setInnerHtml } from '../../js/views/paint-directive.js';
import { watch } from '../../js/views/signal-directives.js';

export const deployStepView = ({ stores, actions }) => {
  const { nav, build, pedal } = stores;

  return html`
    <section
      id="step-deploy"
      class=${watch(() => `step-view${nav.activeStep.value === 'deploy' ? ' active' : ''}`)}
    >
      <div class="step-split-deploy">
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
