/**
 * Fine-Grained Signals + `lit-html` view for Studio Stage 4: Copy to Pedal.
 *
 * Dedicated hardware deployment & safety stage:
 *   - Left Column: Staged `.ZD2` / `.ZIC` Cartridge Summary (`72x97` LCD tile, filename,
 *     DIY ID, `% DSP` cost, freshness check) + 4-Step Hardware Readiness Checklist.
 *   - Right Column: USB-MIDI / WebMIDI Relay Transport, Safe Connect (`Autosave OFF`),
 *     Session Backup (`FLST_SEQ.ZT2`), Safe Install/Uninstall, Rescue, and Live SysEx Console.
 *   - Serverless Mode: Clean CLI / Podman install hand-off with zero duplicated JS SysEx write logic.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { paintSignal, watch } from '../../js/views/signal-directives.js';
import { drawStompboxTilePreview } from '../core/icon-bitmap.js';

export const deployStepView = ({ stores, actions }) => {
  const { nav, build, pedal, project, icon } = stores;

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
          <div class="step-centered">
            <div class="studio-card">
              <div class="card-head">
                <h2>Local Build &amp; Safe Pedal Install (Serverless Mode)</h2>
                <span class="status-pill">Local CLI / Podman</span>
              </div>
              <p class="step-lead" style="margin:2px 0 6px;">
                Final TI TMS320C674x <code>.ZD2</code> compilation and fail-safe <code>FLST_SEQ.ZT2</code> USB-MIDI
                transfers run through the verified Python toolchain (or Podman container) to protect pedal flash storage.
              </p>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  @click=${() => actions.downloadDspFile()}
                >↓ Download ${rawSlug}.dsp</button>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  @click=${() => actions.downloadIconPngs()}
                >↓ Download Icon PNGs (72×97 &amp; 102×128)</button>
              </div>
              <div class="icon-rail-label">Option A — Launch Full Studio Container (Web MIDI enabled)</div>
              <pre class="mono cli-snippet" style="margin-bottom:10px;">podman compose up</pre>
              <div class="icon-rail-label">Option B — Build &amp; Install via CLI</div>
              <pre class="mono cli-snippet">mkdir -p effects/${rawSlug} &amp;&amp; mv ${rawSlug}.dsp icon_*.png effects/${rawSlug}/
zoom-faust-fx build ${rawSlug}
zoom-faust-fx check ${rawSlug}
zoom-faust-fx pedal install ${rawSlug} --dry-run</pre>
              <div class="step-footer">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  data-goto-step="package"
                  @click=${() => nav.setStep('package')}
                >← Back to Package &amp; Build</button>
              </div>
            </div>
          </div>
        `;
      })}

      <div class=${watch(() => `step-split-deploy${pedal.serverlessMode.value ? ' hidden' : ''}`)}>
        <!-- Left Column: Staged .ZD2 Cartridge & 4-Step Hardware Readiness -->
        ${watch(() => {
          const curJob = build.job.value;
          const building = build.building.value;
          const isStale = build.isStale.value;
          const isInstallable = Boolean(curJob && curJob.installable);
          const isConnected = pedal.connected.value;
          const isAutosaveOff = pedal.autosaveOffConfirmed.value;
          const isBackedUp = pedal.backupCompleted.value;
          const dl = Number(curJob?.dspload);
          const dlPct = Number.isFinite(dl) && dl > 0 ? `${((dl / 270) * 100).toFixed(1)}% DSP (${dl}/270)` : null;

          return html`
            <div class="studio-card">
              <div class="card-head">
                <h2>Staged Effect &amp; Readiness</h2>
                <span class="status-pill ${isInstallable ? (isStale ? 'warn' : 'ok') : ''}">
                  ${isInstallable ? (isStale ? 'Build Stale' : 'Ready to Install ✓') : 'No .ZD2 Built'}
                </span>
              </div>
              <p class="step-lead">
                Confirm your compiled <code>.ZD2</code> cartridge and complete the 4 anti-bricking readiness gates before flashing.
              </p>

              <!-- Staged Hardware Cartridge Summary -->
              <div class="staged-cartridge">
                <div class="icon-stompbox-wrap" style="padding:8px;flex-shrink:0;">
                  <canvas
                    width="72"
                    height="97"
                    class="icon-stompbox-canvas"
                    ${paintSignal(drawStompboxTilePreview, () => ({
                      bitmap: icon.activeBitmap.value,
                      label: project.display.value || project.name.value || 'EFFECT',
                    }))}
                  ></canvas>
                </div>
                <div class="staged-cartridge-meta">
                  <div class="staged-cartridge-title mono">
                    ${curJob?.zd2_filename || `${(project.filename.value || 'XXEFFECT').toUpperCase()}.ZD2`}
                  </div>
                  <div class="muted mono" style="font-size:11.5px;">
                    Name: <strong>${project.name.value || 'CustomFX'}</strong> · ID: <code>0x${(project.id.value || '07001000').replace(/^0x/i, '')}</code>
                  </div>
                  ${dlPct
                    ? html`<div class="mono" style="font-size:11.5px;font-weight:700;color:var(--accent-dark);">${dlPct}</div>`
                    : null}
                  ${!isInstallable
                    ? html`
                        <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;">
                          <button
                            type="button"
                            class="btn btn-primary btn-sm"
                            ?disabled=${building}
                            @click=${() => actions.startBuild()}
                          >${building ? 'Building .ZD2…' : 'Build .ZD2 / .ZIC Now'}</button>
                          <button
                            type="button"
                            class="btn btn-ghost btn-sm"
                            @click=${() => nav.setStep('package')}
                          >← Edit Package</button>
                        </div>
                      `
                    : isStale
                    ? html`
                        <div style="margin-top:6px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                          <span style="font-size:11px;color:#92400e;font-weight:700;">Edited since build:</span>
                          <button
                            type="button"
                            class="btn btn-primary btn-sm"
                            ?disabled=${building}
                            @click=${() => actions.startBuild()}
                          >${building ? 'Rebuilding…' : 'Rebuild .ZD2'}</button>
                        </div>
                      `
                    : null}
                </div>
              </div>

              <!-- 4-Step Hardware Readiness Rail -->
              <div class="readiness-list">
                <div class="readiness-item ${isInstallable ? 'ok' : ''}">
                  <span class="readiness-num">${isInstallable ? '✓' : '1'}</span>
                  <div>
                    <strong>Verified .ZD2 &amp; REPORT.md Gate</strong>
                    <div class="muted" style="font-size:11px;">
                      ${isInstallable
                        ? `${curJob.zd2_filename} + ${curJob.zic_filename || 'icon'} passed CRC32 & SAFE-DSP envelope checks.`
                        : 'Build .ZD2 / .ZIC in Step 3 (or click Build Now above) so ABI & container checks pass.'}
                    </div>
                  </div>
                </div>

                <div class="readiness-item ${isConnected && isAutosaveOff ? 'ok' : ''}">
                  <span class="readiness-num">${isConnected && isAutosaveOff ? '✓' : '2'}</span>
                  <div>
                    <strong>Safe Connect &amp; Autosave OFF</strong>
                    <div class="muted" style="font-size:11px;">
                      ${isConnected && isAutosaveOff
                        ? 'Pedal connected and Autosave confirmed OFF via SysEx ACK.'
                        : 'Open Web MIDI (if in browser/Podman) and click Safe Connect.'}
                    </div>
                  </div>
                </div>

                <div class="readiness-item ${isBackedUp ? 'ok' : ''}">
                  <span class="readiness-num">${isBackedUp ? '✓' : '3'}</span>
                  <div>
                    <strong>Session Backup (<code>FLST_SEQ.ZT2</code>)</strong>
                    <div class="muted" style="font-size:11px;">
                      ${isBackedUp
                        ? 'Current effect list backed up for instant Rescue recovery.'
                        : 'Click Backup Pedal before any install or uninstall operation.'}
                    </div>
                  </div>
                </div>

                <div class="readiness-item ${isInstallable && isConnected && isAutosaveOff && isBackedUp ? 'ok' : ''}">
                  <span class="readiness-num">4</span>
                  <div>
                    <strong>Readback-Verified Install</strong>
                    <div class="muted" style="font-size:11px;">
                      Checks &gt;= 100 KB free flash margin, uploads &amp; byte-compares <code>.ZD2</code>/<code>.ZIC</code>, and verifies <code>FLST_SEQ.ZT2</code>.
                    </div>
                  </div>
                </div>
              </div>

              <div class="step-footer" style="margin-top:auto;">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  data-goto-step="package"
                  @click=${() => nav.setStep('package')}
                >← Back to Package &amp; Build</button>
              </div>
            </div>
          `;
        })}

        <!-- Right Column: Zoom MS Plus Pedal Controls & Live SysEx Console -->
        ${watch(() => {
          const pedalUi = pedal.uiModel.value;
          const midiPortBadge = pedal.midiPortBadge.value;
          const transportMode = pedal.transportMode.value;
          const logList = pedal.logs.value;

          return html`
            <div class="studio-card">
              <div class="card-head">
                <h2>Zoom MS Plus Pedal (<code>SAFETY.md</code>)</h2>
                <span
                  id="autosaveBadge"
                  class="status-pill${pedalUi.autosaveCls ? ` ${pedalUi.autosaveCls}` : ''}"
                >${pedalUi.autosaveText}</span>
              </div>
              <p class="step-lead">Connects over USB-MIDI with Autosave-OFF verification, session backup, and Rescue recovery.</p>

              <div class="transport-row">
                <label class="transport-label">MIDI Transport:</label>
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
                ${logList.length === 0
                  ? html`<div style="color:#7b8fa8;">Ready. Connect your Zoom MS Plus pedal via USB and follow steps 1 → 4 above.</div>`
                  : logList.map((entry) => {
                      const cls =
                        entry.level === 'error'
                          ? 'pedal-log-error'
                          : entry.level === 'warning'
                          ? 'pedal-log-warn'
                          : '';
                      return html`<div class=${cls}>[${entry.level}] ${entry.message}</div>`;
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
