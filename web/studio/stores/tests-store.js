/**
 * Studio Native C Kernel Test Suite Store (`createTestsStore` — Step 2: Test & Debug).
 */

import { batch, readonly, signal } from '../../js/core/signals.js';

export function createTestsStore(initial = {}) {
  const running = signal(Boolean(initial.running ?? false));
  const badgeText = signal(initial.badgeText ?? 'Not run');
  const badgeCls = signal(initial.badgeCls ?? '');
  const stepBadge = signal(initial.stepBadge ?? { text: 'Not run', cls: '' });
  const metrics = signal(Array.isArray(initial.metrics) ? [...initial.metrics] : []);
  const checks = signal(initial.checks ?? null);
  const errorCard = signal(initial.errorCard ?? null);

  return {
    running: readonly(running),
    badgeText: readonly(badgeText),
    badgeCls: readonly(badgeCls),
    stepBadge: readonly(stepBadge),
    metrics: readonly(metrics),
    checks: readonly(checks),
    errorCard: readonly(errorCard),

    // ---- Action Methods ----
    startSuite() {
      batch(() => {
        running.value = true;
        badgeText.value = 'Running…';
        badgeCls.value = '';
        metrics.value = [];
        checks.value = null;
        errorCard.value = null;
      });
    },

    finishSuiteSuccess(data) {
      const summary = String(data.summary || '');
      const hasWarn =
        summary.toLowerCase().includes('warn') ||
        (Array.isArray(data.checks) && data.checks.some((c) => c.status === 'warn'));
      const testCls = data.passed ? (hasWarn ? 'warn' : 'ok') : 'fail';
      const gs = data.gain_staging || {};
      const nextMetrics = Array.isArray(data.metrics)
        ? data.metrics
        : [
            `Gain: ${gs.gain_db >= 0 ? '+' : ''}${gs.gain_db} dB`,
            `Peak: ${gs.peak_out}`,
            `Clip: ${gs.dac_clip_pct}%`,
            `DC: ${gs.dc_offset}`,
            `Byp: ${gs.bypass_gain_db >= 0 ? '+' : ''}${gs.bypass_gain_db} dB`,
            `State: ${data.state_bytes} B`,
          ];
      const durPart = Number.isFinite(data.duration_ms) ? ` (${data.duration_ms} ms)` : '';
      batch(() => {
        running.value = false;
        badgeText.value = `${summary}${durPart}`;
        badgeCls.value = testCls;
        stepBadge.value = {
          text: data.passed ? (testCls === 'warn' ? 'Warn' : 'PASS ✓') : 'FAIL',
          cls: testCls,
        };
        metrics.value = nextMetrics;
        checks.value = data.checks || [];
        errorCard.value = null;
      });
    },

    finishSuiteFail(errorMessage) {
      batch(() => {
        running.value = false;
        badgeText.value = 'ERROR';
        badgeCls.value = 'fail';
        metrics.value = [];
        checks.value = null;
        errorCard.value = String(errorMessage || 'Error');
      });
    },
  };
}
