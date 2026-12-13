/**
 * Fine-Grained Signals + `lit-html` view for Studio Stage 2: Test & Debug.
 *
 * Compact 3-column hardware analyzer panel (meters & threshold bars over prose):
 *   1. Signal & Headroom   — Center-zero gain meter, NOM/HOT peak bars, 4 LED checks
 *   2. Aliasing & Time     — 1x/8x foldback threshold bar & 1x/2x time-constant drift bar
 *   3. C674x DSP & Memory  — Backlit LCD % DSP gauge, State/188 B bar, SDRAM/516 KB bar, ABI LEDs
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { clamp } from '../../js/core/fp.js';
import { watch } from '../../js/views/signal-directives.js';

function toneOf(status) {
  if (status === 'pass' || status === 'ok') return 'ok';
  if (status === 'warn') return 'warn';
  if (status === 'fail') return 'fail';
  return 'idle';
}

function fmtSignedDb(v, digits = 1) {
  if (!Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)} dB`;
}

/**
 * Threshold bar meter for dB quantities (`minDb` -> 0%, `maxDb` -> 100%)
 * with a vertical limit hairline at `limitDb`.
 */
function dbThresholdBar({ label, valueText, subLeft, subRight, db, minDb, maxDb, limitDb, tone, disabled = false }) {
  const span = maxDb - minDb;
  const fillPct = Number.isFinite(db) && !disabled ? clamp(2, 100, ((db - minDb) / span) * 100) : 0;
  const limitPct = Number.isFinite(limitDb) ? clamp(0, 100, ((limitDb - minDb) / span) * 100) : null;

  return html`
    <div class="an-meter${disabled ? ' is-disabled' : ''}">
      <div class="an-meter-head">
        <span class="an-meter-label">${label}</span>
        <span class="an-meter-val mono ${tone}">${valueText}</span>
      </div>
      <div class="an-track">
        <div class="an-fill ${tone}" style="width:${fillPct}%"></div>
        ${limitPct !== null
          ? html`<span class="an-tick" style="left:${limitPct}%" title="Limit ${limitDb} dB"></span>`
          : null}
      </div>
      <div class="an-scale mono">
        <span>${subLeft}</span>
        <span>${subRight}</span>
      </div>
    </div>
  `;
}

/**
 * Center-zero bidirectional gain bar (`-12 dB .. 0 dB .. +12 dB`, target band `[-3, +3 dB]`).
 */
function bipolarGainBar(gainDb) {
  const hasVal = Number.isFinite(gainDb);
  const clamped = hasVal ? clamp(-12, 12, gainDb) : 0;
  const pct = (Math.abs(clamped) / 24) * 100;
  const left = clamped >= 0 ? 50 : 50 - pct;
  const tone = !hasVal ? 'idle' : Math.abs(gainDb) <= 3.0 ? 'ok' : Math.abs(gainDb) <= 6.0 ? 'warn' : 'fail';

  return html`
    <div class="an-meter">
      <div class="an-meter-head">
        <span class="an-meter-label">UNITY GAIN</span>
        <span class="an-meter-val mono ${tone}">${hasVal ? fmtSignedDb(gainDb, 1) : '—'}</span>
      </div>
      <div class="an-track an-track-bipolar">
        <span class="an-target-zone" style="left:37.5%;width:25%" title="Target +-3 dB unity window"></span>
        <span class="an-center-tick"></span>
        ${hasVal
          ? html`<div class="an-fill ${tone}" style="left:${left}%;width:${Math.max(1.5, pct)}%"></div>`
          : null}
      </div>
      <div class="an-scale mono">
        <span>-12 dB</span>
        <span>±3 dB target</span>
        <span>+12 dB</span>
      </div>
    </div>
  `;
}

/**
 * Linear capacity / peak bar (`0 .. max`, optional limit tick).
 */
function capacityBar({ label, valueText, subLeft, subRight, value, max, tickAt = null, tone }) {
  const hasVal = Number.isFinite(value) && max > 0;
  const pct = hasVal ? clamp(value > 0 ? 1.5 : 0, 100, (value / max) * 100) : 0;
  const tickPct = Number.isFinite(tickAt) && max > 0 ? clamp(0, 100, (tickAt / max) * 100) : null;

  return html`
    <div class="an-meter">
      <div class="an-meter-head">
        <span class="an-meter-label">${label}</span>
        <span class="an-meter-val mono ${tone}">${valueText}</span>
      </div>
      <div class="an-track">
        <div class="an-fill ${tone}" style="width:${pct}%"></div>
        ${tickPct !== null
          ? html`<span class="an-tick" style="left:${tickPct}%"></span>`
          : null}
      </div>
      ${subLeft || subRight
        ? html`
            <div class="an-scale mono">
              <span>${subLeft || ''}</span>
              <span>${subRight || ''}</span>
            </div>
          `
        : null}
    </div>
  `;
}

function ledRow({ label, value, tone = 'idle', errorDetail = null }) {
  return html`
    <div class="hw-led-item">
      <div class="hw-led-row">
        <span class="hw-led-left">
          <span class="hw-led ${tone}"></span>
          <span class="hw-led-name">${label}</span>
        </span>
        <span class="hw-led-val mono ${tone}">${value}</span>
      </div>
      ${errorDetail
        ? html`<div class="hw-led-err mono">${errorDetail}</div>`
        : null}
    </div>
  `;
}

function shortCheckValue(chk, gs) {
  if (!chk) return '—';
  if (chk.status === 'fail') return 'FAIL';
  if (chk.id === 'silence_stability') {
    const m = /peak=([0-9.]+)/.exec(chk.detail || '');
    return m ? `${Number(m[1]).toFixed(4)} pk` : '0.0000 pk';
  }
  if (chk.id === 'gain_staging') {
    if (gs && Number.isFinite(gs.bypass_gain_db)) return `byp ${fmtSignedDb(gs.bypass_gain_db, 2)}`;
    return chk.status === 'pass' ? 'OK' : 'WARN';
  }
  if (chk.id === 'dry_wet_delta') {
    return chk.status === 'pass' ? 'Active' : 'Dry match';
  }
  if (chk.id === 'param_fuzz') {
    const m = /Tested\s+(\d+)/.exec(chk.detail || '');
    return m ? `${m[1]} knobs · OK` : 'Guard OK';
  }
  return chk.status.toUpperCase();
}

export const testStepView = ({ stores, actions }) => {
  const { nav, tests, project, pedal } = stores;

  return watch(() => {
    const active = nav.activeStep.value === 'test';
    const isServerless = pedal.serverlessMode.value;
    const running = tests.running.value;
    const stageText = tests.stageText.value;
    const isStale = tests.isStale.value;
    const badgeCls = tests.badgeCls.value;
    const badgeText = tests.badgeText.value;
    const errorCard = tests.errorCard.value;
    const checks = tests.checks.value;
    const gs = tests.gainStaging.value;
    const bench = tests.benchmark.value;
    const alias = tests.aliasing.value;
    const heavyOn = tests.heavyAliasing.value;
    const intentOn = project.intentionalAliasing.value;
    const stateBytes = tests.stateBytes.value;
    const sdramBytes = tests.sdramBytes.value;

    const byId = {};
    if (Array.isArray(checks)) {
      for (const c of checks) byId[c.id] = c;
    }

    const overallTone = running ? 'idle' : isStale ? 'warn' : toneOf(badgeCls);
    const unscaledTime =
      alias && alias.available && (alias.aliasing_computed === false || alias.mean_alias_db === null);
    const flowState = stores.flow.value;
    const isRunCta = flowState.actionId === 'run-tests';
    const isFixCta = flowState.actionId === 'goto-draft';
    const isNextCta = flowState.actionId === 'goto-package';
    const hasRunBefore = Boolean(tests.verifiedDspHash.value);

    return html`
      <section id="step-test" class="step-view${active ? ' active' : ''}">
        <div class="verify-shell">
          <!-- Compact Single-Row Instrument Toolbar -->
          <div class="verify-toolbar">
            <div class="verify-toolbar-left">
              <button
                id="runTestsBtn"
                type="button"
                class="btn ${isRunCta ? 'btn-cta' : 'btn-ghost'} btn-sm"
                ?disabled=${running}
                @click=${() => actions.runVerification()}
              >${running
                ? 'Running…'
                : isServerless
                ? hasRunBefore
                  ? '▶ Re-run Audio Checks'
                  : '▶ Run Audio Checks'
                : hasRunBefore
                ? '▶ Re-run Verification'
                : '▶ Run Verification'}</button>

              <span id="testSuiteBadge" class="hw-tag ${overallTone}">
                <span class="hw-led ${overallTone}"></span>
                ${isStale && !running ? `STALE · ${badgeText}` : badgeText}
              </span>

              ${!isServerless
                ? html`
                    <label class="hw-switch" title="Also test primary Drive/Gain/Dist/Fuzz knob at 85%">
                      <input
                        id="chkHeavyAliasing"
                        type="checkbox"
                        .checked=${heavyOn}
                        @change=${(e) => actions.toggleHeavyAliasing(e.target.checked)}
                      />
                      <span>85% Drive</span>
                    </label>
                    <label class="hw-switch" title='Syncs declare zd2_intentional_aliasing "true"; for lo-fi / bitcrusher effects'>
                      <input
                        id="chkIntentionalAliasing"
                        type="checkbox"
                        .checked=${intentOn}
                        @change=${(e) => actions.toggleIntentionalAliasing(e.target.checked)}
                      />
                      <span>Lo-Fi Alias</span>
                    </label>
                  `
                : null}

              ${running && stageText
                ? html`<span class="verify-stage-inline mono">${stageText}</span>`
                : null}
            </div>

            <div class="verify-toolbar-right">
              ${!isServerless && bench && bench.available && !bench.error
                ? html`
                    <button
                      id="verifyViewAsmBtn"
                      type="button"
                      class="btn btn-ghost btn-sm"
                      @click=${() => nav.inspectAsmShortcut()}
                    >Inspect C674x Asm →</button>
                  `
                : null}
            </div>
          </div>

          ${errorCard
            ? html`
                <div class="an-error-strip mono">
                  <strong>HARNESS ERROR:</strong> ${errorCard}
                </div>
              `
            : null}

          <!-- 3-Column Visual Instrument Rack -->
          <div class="verify-rack">
            <!-- MODULE 1: SIGNAL & HEADROOM -->
            <div class="studio-card an-card">
              <div class="card-head">
                <h2>1. Signal &amp; Headroom</h2>
                <span class="hw-tag ${checks ? (checks.some((c) => c.status === 'fail') ? 'fail' : checks.some((c) => c.status === 'warn') ? 'warn' : 'ok') : 'idle'}">
                  <span class="hw-led ${checks ? (checks.some((c) => c.status === 'fail') ? 'fail' : checks.some((c) => c.status === 'warn') ? 'warn' : 'ok') : 'idle'}"></span>
                  ${checks ? `${checks.filter((c) => c.status === 'pass').length}/${checks.length}` : 'IDLE'}
                </span>
              </div>

              ${bipolarGainBar(gs?.gain_db)}

              ${capacityBar({
                label: 'NOMINAL PEAK (0.24 RMS)',
                valueText: Number.isFinite(gs?.peak_out) ? `${gs.peak_out.toFixed(2)} pk` : '—',
                subLeft: '0.0',
                subRight: Number.isFinite(gs?.dac_clip_pct) ? `${gs.dac_clip_pct.toFixed(1)}% clip (1.0 DAC)` : '1.0 DAC | 1.5',
                value: gs?.peak_out,
                max: 1.5,
                tickAt: 1.0,
                tone: !Number.isFinite(gs?.peak_out) ? 'idle' : gs.peak_out > 1.0 ? 'warn' : 'ok',
              })}

              ${capacityBar({
                label: 'HOT BUS PEAK',
                valueText: Number.isFinite(gs?.hot_peak_out) ? `${gs.hot_peak_out.toFixed(2)} pk` : '—',
                subLeft: '0.0',
                subRight: Number.isFinite(gs?.hot_dac_clip_pct) ? `${gs.hot_dac_clip_pct.toFixed(1)}% hot clip` : '1.0 DAC | 1.5',
                value: gs?.hot_peak_out,
                max: 1.5,
                tickAt: 1.0,
                tone: !Number.isFinite(gs?.hot_peak_out) ? 'idle' : gs.hot_dac_clip_pct > 5 ? 'warn' : 'ok',
              })}

              <div id="testChecksList" class="hw-led-list">
                ${ledRow({
                  label: 'Silence & DC',
                  value: shortCheckValue(byId.silence_stability, gs),
                  tone: toneOf(byId.silence_stability?.status),
                  errorDetail: byId.silence_stability?.status === 'fail' ? byId.silence_stability.detail : null,
                })}
                ${ledRow({
                  label: 'Bypass Unity',
                  value: shortCheckValue(byId.gain_staging, gs),
                  tone: toneOf(byId.gain_staging?.status),
                  errorDetail: byId.gain_staging?.status === 'fail' ? byId.gain_staging.detail : null,
                })}
                ${ledRow({
                  label: 'Wet Signal',
                  value: shortCheckValue(byId.dry_wet_delta, gs),
                  tone: toneOf(byId.dry_wet_delta?.status),
                  errorDetail: byId.dry_wet_delta?.status === 'fail' ? byId.dry_wet_delta.detail : null,
                })}
                ${ledRow({
                  label: 'Knob Sweep & Guard',
                  value: shortCheckValue(byId.param_fuzz, gs),
                  tone: toneOf(byId.param_fuzz?.status),
                  errorDetail: byId.param_fuzz?.status === 'fail' ? byId.param_fuzz.detail : null,
                })}
              </div>
            </div>

            <!-- MODULE 2: ALIASING & TIME SCALING -->
            <div class="studio-card an-card">
              <div class="card-head">
                <h2>2. Aliasing &amp; Time</h2>
                ${isServerless
                  ? html`<span class="hw-tag idle">PODMAN / CLI</span>`
                  : html`
                      <span class="hw-tag ${alias && alias.available ? toneOf(alias.status) : 'idle'}">
                        <span class="hw-led ${alias && alias.available ? toneOf(alias.status) : 'idle'}"></span>
                        ${!alias
                          ? 'IDLE'
                          : !alias.available
                          ? 'UNAVAILABLE'
                          : unscaledTime
                          ? 'UNSCALED TIME'
                          : (alias.statuses || []).join('+') || alias.status.toUpperCase()}
                      </span>
                    `}
              </div>

              ${isServerless
                ? html`
                    <div class="an-offline-note">
                      1x/2x time-constant &amp; 1x/8x oversampled aliasing meters run via the local or Podman container.
                    </div>
                  `
                : html`
                    ${dbThresholdBar({
                      label: '1x / 8x NYQUIST ALIASING',
                      valueText: unscaledTime
                        ? 'N/A'
                        : Number.isFinite(alias?.mean_alias_db)
                        ? fmtSignedDb(alias.mean_alias_db, 1)
                        : '—',
                      subLeft: '-100 dB',
                      subRight:
                        !unscaledTime && Number.isFinite(alias?.peak_alias_db)
                          ? `pk ${fmtSignedDb(alias.peak_alias_db, 0)} @ ${((alias.peak_freq_hz || 0) / 1000).toFixed(1)}k | -40 max`
                          : 'limit <= -40 dB',
                      db: alias?.mean_alias_db,
                      minDb: -100,
                      maxDb: 0,
                      limitDb: -40,
                      tone: unscaledTime ? 'fail' : alias && alias.available ? toneOf(alias.status) : 'idle',
                      disabled: Boolean(unscaledTime),
                    })}

                    ${!unscaledTime && Number.isFinite(alias?.heavy_mean_alias_db)
                      ? dbThresholdBar({
                          label: '85% DRIVE ALIASING',
                          valueText: fmtSignedDb(alias.heavy_mean_alias_db, 1),
                          subLeft: '-100 dB',
                          subRight: `pk ${fmtSignedDb(alias.heavy_peak_alias_db, 0)} @ ${((alias.heavy_peak_freq_hz || 0) / 1000).toFixed(1)}k`,
                          db: alias.heavy_mean_alias_db,
                          minDb: -100,
                          maxDb: 0,
                          limitDb: -40,
                          tone: alias.is_intentional
                            ? 'ok'
                            : alias.heavy_mean_alias_db <= -40
                            ? 'ok'
                            : alias.heavy_mean_alias_db <= -35
                            ? 'warn'
                            : 'fail',
                        })
                      : null}

                    ${dbThresholdBar({
                      label: '1x / 2x TIME-CONSTANT HEURISTIC',
                      valueText: Number.isFinite(alias?.sr_drift_db) ? fmtSignedDb(alias.sr_drift_db, 1) : '—',
                      subLeft: '-80 dB',
                      subRight: `limit <= ${alias?.max_sr_drift_db ?? -20} dB`,
                      db: alias?.sr_drift_db,
                      minDb: -80,
                      maxDb: 0,
                      limitDb: alias?.max_sr_drift_db ?? -20,
                      tone: !Number.isFinite(alias?.sr_drift_db)
                        ? 'idle'
                        : unscaledTime
                        ? 'fail'
                        : 'ok',
                    })}

                    <div class="an-caption">
                      1x/2x spots unscaled delays or poles missing <code>pedal.lib</code> time helpers (<code>pd_ms2samp</code>).
                    </div>

                    ${alias && !alias.available
                      ? html`<div class="an-alert warn mono">${alias.reason || 'Compiler unavailable'}</div>`
                      : unscaledTime
                      ? html`
                          <div class="an-alert fail">
                            Not able to compute aliasing due to unscaled time-dependent constants. Use <code>pd_ms2samp</code> / <code>ma.SR</code>.
                          </div>
                        `
                      : alias?.suggestion
                      ? html`<div class="an-alert ${toneOf(alias.status)}">${alias.suggestion}</div>`
                      : null}
                  `}
            </div>

            <!-- MODULE 3: TI C674x DSP & MEMORY -->
            <div class="studio-card an-card">
              <div class="card-head">
                <h2>3. C674x DSP &amp; Memory</h2>
                ${isServerless
                  ? html`<span class="hw-tag idle">PODMAN / CLI</span>`
                  : html`
                      <span class="hw-tag ${bench && bench.available ? toneOf(bench.status) : 'idle'}">
                        <span class="hw-led ${bench && bench.available ? toneOf(bench.status) : 'idle'}"></span>
                        ${!bench ? 'IDLE' : !bench.available ? 'NO TI CGT' : bench.error ? 'FAIL' : `${bench.dspload_pct}% CPU`}
                      </span>
                    `}
              </div>

              ${isServerless
                ? html`
                    <div class="an-offline-note">
                      TI TMS320C674x VLIW cycle &amp; register-spill meters run via the local or Podman container.
                    </div>
                  `
                : bench && bench.available && bench.error
                ? html`<div class="an-alert fail mono">${bench.error}</div>`
                : html`
                    <!-- Backlit Green LCD DSP Load Bar -->
                    <div class="dsp-budget-lcd">
                      <div class="dsp-budget-top">
                        <span class="dsp-budget-pct">
                          ${bench && bench.available ? `${bench.dspload_pct}% DSP CPU` : '—% DSP CPU'}
                        </span>
                        <span class="dsp-budget-sub">
                          ${bench && bench.available ? `${bench.dspload} / 270 units` : '270-unit slot budget'}
                        </span>
                      </div>
                      <div class="dsp-budget-track">
                        <div
                          class="dsp-budget-fill"
                          style="width:${bench && bench.available ? clamp(2, 100, bench.dspload_pct) : 0}%"
                        ></div>
                      </div>
                    </div>

                    ${capacityBar({
                      label: 'ON-CHIP STATE (instance[2])',
                      valueText: stateBytes > 0 ? `${stateBytes} / 188 B` : '— / 188 B',
                      subLeft: '0 B',
                      subRight: stateBytes > 0 ? `${Math.round((stateBytes / 188) * 100)}%` : '188 B max',
                      value: stateBytes > 0 ? stateBytes : NaN,
                      max: 188,
                      tickAt: 188,
                      tone: stateBytes === 0 ? 'idle' : stateBytes > 188 ? 'fail' : stateBytes > 164 ? 'warn' : 'ok',
                    })}

                    ${capacityBar({
                      label: 'SDRAM DELAY RAM (instance[3])',
                      valueText:
                        stateBytes > 0 || sdramBytes > 0
                          ? `${(sdramBytes / 1024).toFixed(1)} / 516.8 KB`
                          : '— / 516.8 KB',
                      subLeft: '0 KB',
                      subRight:
                        stateBytes > 0 || sdramBytes > 0
                          ? sdramBytes === 0
                            ? 'L1/L2 only'
                            : `${Math.round((sdramBytes / 529200) * 100)}%`
                          : '516.8 KB max',
                      value: stateBytes > 0 || sdramBytes > 0 ? sdramBytes : NaN,
                      max: 529200,
                      tickAt: 529200,
                      tone:
                        stateBytes === 0 && sdramBytes === 0
                          ? 'idle'
                          : sdramBytes > 529200
                          ? 'fail'
                          : sdramBytes > 450000
                          ? 'warn'
                          : 'ok',
                    })}

                    <div class="hw-led-list">
                      ${ledRow({
                        label: 'VLIW Loop',
                        value:
                          bench && bench.available
                            ? `${bench.loop_type} (${bench.iter_cyc}×${bench.trip_count})`
                            : '—',
                        tone: !bench || !bench.available ? 'idle' : bench.is_pipelined ? 'ok' : 'warn',
                      })}
                      ${ledRow({
                        label: 'Cycles / Block',
                        value:
                          bench && bench.available
                            ? `${bench.vliw_cycles} (${bench.total_estimated_cycles} w/ RAM)`
                            : '—',
                        tone: !bench || !bench.available ? 'idle' : 'ok',
                      })}
                      ${ledRow({
                        label: 'SAFE-DSP ABI',
                        value:
                          bench && bench.available
                            ? bench.safe_dsp?.passed
                              ? '0 CALLP · 0 B14'
                              : 'VIOLATION'
                            : '—',
                        tone: !bench || !bench.available ? 'idle' : bench.safe_dsp?.passed ? 'ok' : 'fail',
                        errorDetail: bench?.safe_dsp?.errors?.length ? bench.safe_dsp.errors.join(' | ') : null,
                      })}
                      ${ledRow({
                        label: 'Stack Frame',
                        value:
                          bench && bench.available
                            ? bench.safe_dsp?.registers_only
                              ? 'Registers only'
                              : `B15 (${bench.safe_dsp?.stack_ops || 0} ops)`
                            : '—',
                        tone: !bench || !bench.available ? 'idle' : 'ok',
                      })}
                    </div>

                    ${bench && !bench.available
                      ? html`<div class="an-alert warn mono">${bench.reason || 'TI CGT unavailable'}</div>`
                      : null}
                  `}
            </div>
          </div>

          <!-- Consistent Step Navigation Footer -->
          <div class="step-footer-card">
            <button
              type="button"
              class="btn ${isFixCta ? 'btn-cta' : 'btn-ghost'} btn-sm"
              data-goto-step="draft"
              @click=${() => nav.setStep('draft')}
            >${isFixCta ? '← Fix in Draft' : '← Back to Draft'}</button>
            <div class="step-footer-hint">${flowState.hint}</div>
            <button
              type="button"
              class="btn ${isNextCta ? 'btn-cta' : 'btn-ghost'} btn-sm"
              data-goto-step="package"
              @click=${() => nav.setStep('package')}
            >Continue: Package →</button>
          </div>
        </div>
      </section>
    `;
  });
};
