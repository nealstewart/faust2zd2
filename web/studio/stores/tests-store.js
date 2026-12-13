/**
 * Studio Unified Stage-2 Verification Store (`createTestsStore` — Step 2: Test & Debug).
 *
 * Combines:
 *  1. Host Audio, Gain-Staging & Memory Checks (`checks`, `metrics`, `gainStaging`)
 *  2. TI C674x Hardware VLIW Benchmark & `SAFE-DSP` Gate (`benchmark`)
 *  3. Multi-Rate 1x/2x `SR_DRIFT` & 1x/8x Nyquist Chirp Aliasing (`aliasing`, `heavyAliasing`)
 *  4. Automatic `Stale` tracking against `projectStore.dspBodyHash`
 */

import { batch, computed, readonly, signal } from '../../js/core/signals.js';

export function createTestsStore(initial = {}, projectStore = null) {
  const running = signal(Boolean(initial.running ?? false));
  const stageText = signal(initial.stageText ?? '');
  const badgeText = signal(initial.badgeText ?? 'Not run');
  const badgeCls = signal(initial.badgeCls ?? '');
  const baseStepBadge = signal(initial.stepBadge ?? { text: 'Not run', cls: '' });
  const metrics = signal(Array.isArray(initial.metrics) ? [...initial.metrics] : []);
  const checks = signal(initial.checks ?? null);
  const gainStaging = signal(initial.gainStaging ?? null);
  const benchmark = signal(initial.benchmark ?? null);
  const aliasing = signal(initial.aliasing ?? null);
  const heavyAliasing = signal(Boolean(initial.heavyAliasing ?? false));
  const stateBytes = signal(Number(initial.stateBytes ?? 0));
  const sdramBytes = signal(Number(initial.sdramBytes ?? 0));
  const verifiedDspHash = signal(initial.verifiedDspHash ?? null);
  const errorCard = signal(initial.errorCard ?? null);

  const isStale = computed(() => {
    const vHash = verifiedDspHash.value;
    if (!vHash || !projectStore || !projectStore.dspBodyHash) return false;
    return vHash !== projectStore.dspBodyHash.value;
  });

  const stepBadge = computed(() => {
    if (running.value) return { text: 'Running…', cls: '' };
    const base = baseStepBadge.value;
    if (isStale.value && base.text !== 'Not run') {
      return { text: 'Stale', cls: 'warn' };
    }
    return base;
  });

  function buildAudioMetrics(data) {
    if (Array.isArray(data.metrics)) return data.metrics;
    const gs = data.gain_staging || {};
    const out = [];
    if (Number.isFinite(gs.gain_db)) out.push(`Gain: ${gs.gain_db >= 0 ? '+' : ''}${gs.gain_db} dB`);
    if (Number.isFinite(gs.peak_out)) out.push(`Peak: ${gs.peak_out}`);
    if (Number.isFinite(gs.hot_peak_out)) out.push(`Hot: ${gs.hot_peak_out}`);
    if (Number.isFinite(gs.dac_clip_pct)) out.push(`Clip: ${gs.dac_clip_pct}%`);
    if (Number.isFinite(gs.bypass_gain_db)) {
      out.push(`Byp: ${gs.bypass_gain_db >= 0 ? '+' : ''}${gs.bypass_gain_db} dB`);
    }
    if (Number.isFinite(data.state_bytes) && data.state_bytes > 0) {
      out.push(`State: ${data.state_bytes} B / 188 B`);
    }
    if (Number.isFinite(data.sdram_bytes) && data.sdram_bytes > 0) {
      out.push(`SDRAM: ${(data.sdram_bytes / 1024).toFixed(1)} KB`);
    }
    return out;
  }

  return {
    running: readonly(running),
    stageText: readonly(stageText),
    badgeText: readonly(badgeText),
    badgeCls: readonly(badgeCls),
    stepBadge,
    isStale,
    metrics: readonly(metrics),
    checks: readonly(checks),
    gainStaging: readonly(gainStaging),
    benchmark: readonly(benchmark),
    aliasing: readonly(aliasing),
    heavyAliasing: readonly(heavyAliasing),
    stateBytes: readonly(stateBytes),
    sdramBytes: readonly(sdramBytes),
    verifiedDspHash: readonly(verifiedDspHash),
    errorCard: readonly(errorCard),

    // ---- Action Methods ----
    setHeavyAliasing(on) {
      heavyAliasing.value = Boolean(on);
    },

    startSuite(label = 'Compiling kernel & running verification…') {
      batch(() => {
        running.value = true;
        stageText.value = label;
        badgeText.value = 'Running…';
        badgeCls.value = '';
        metrics.value = [];
        checks.value = null;
        gainStaging.value = null;
        benchmark.value = null;
        aliasing.value = null;
        errorCard.value = null;
      });
    },

    applyStreamEvent(ev, currentDspHash = null) {
      if (!ev || typeof ev !== 'object') return;
      batch(() => {
        if (ev.type === 'kernel') {
          stateBytes.value = Number(ev.state_bytes || 0);
          sdramBytes.value = Number(ev.sdram_bytes || 0);
          stageText.value = 'Running host audio & gain-staging checks…';
        } else if (ev.type === 'audio' && ev.audio) {
          const a = ev.audio;
          if (a.ok) {
            checks.value = a.checks || [];
            gainStaging.value = a.gain_staging || null;
            metrics.value = buildAudioMetrics(a);
          } else {
            errorCard.value = a.message || 'Host audio check failed';
          }
          stageText.value = 'Running TI C674x VLIW benchmark & SAFE-DSP check…';
        } else if (ev.type === 'benchmark' && ev.benchmark) {
          benchmark.value = ev.benchmark;
          stageText.value = 'Running 1x/2x SR-drift & 1x/8x chirp aliasing audit…';
        } else if (ev.type === 'aliasing' && ev.aliasing) {
          aliasing.value = ev.aliasing;
        } else if (ev.type === 'complete') {
          this.applyVerificationComplete(ev, currentDspHash);
        } else if (ev.type === 'error') {
          this.finishSuiteFail(ev.message || 'Verification failed');
        }
      });
    },

    applyVerificationComplete(data, currentDspHash = null) {
      const audio = data.audio || {};
      const bench = data.benchmark || null;
      const alias = data.aliasing || null;
      const status = data.status || (data.passed ? 'pass' : 'fail');
      const cls = status === 'fail' ? 'fail' : status === 'warn' ? 'warn' : 'ok';
      const durPart = Number.isFinite(data.duration_ms) ? ` (${Math.round(data.duration_ms)} ms)` : '';
      const label = status === 'fail' ? 'FAIL' : status === 'warn' ? 'PASS (warnings)' : 'PASS';

      let railText = status === 'fail' ? 'FAIL' : status === 'warn' ? 'Warn' : 'PASS ✓';
      if (status !== 'fail' && bench && bench.available && Number.isFinite(bench.dspload_pct)) {
        railText = `${Math.round(bench.dspload_pct)}% DSP${status === 'warn' ? ' !' : ' ✓'}`;
      }

      batch(() => {
        running.value = false;
        stageText.value = '';
        if (Number.isFinite(data.state_bytes)) stateBytes.value = data.state_bytes;
        if (Number.isFinite(data.sdram_bytes)) sdramBytes.value = data.sdram_bytes;
        if (audio.ok) {
          checks.value = audio.checks || [];
          gainStaging.value = audio.gain_staging || null;
          metrics.value = buildAudioMetrics({
            ...audio,
            state_bytes: data.state_bytes ?? audio.state_bytes,
            sdram_bytes: data.sdram_bytes ?? audio.sdram_bytes,
          });
          errorCard.value = null;
        } else if (audio.message) {
          errorCard.value = audio.message;
        }
        if (bench) benchmark.value = bench;
        if (alias) aliasing.value = alias;
        badgeText.value = `${label}${durPart}`;
        badgeCls.value = cls;
        baseStepBadge.value = { text: railText, cls };
        verifiedDspHash.value = currentDspHash;
      });
    },

    // Backwards-compatible host/browser suite completion (also used in Serverless Mode)
    finishSuiteSuccess(data, currentDspHash = null) {
      const summary = String(data.summary || '');
      const hasWarn =
        summary.toLowerCase().includes('warn') ||
        (Array.isArray(data.checks) && data.checks.some((c) => c.status === 'warn'));
      const testCls = data.passed ? (hasWarn ? 'warn' : 'ok') : 'fail';
      const nextMetrics = buildAudioMetrics(data);
      const durPart = Number.isFinite(data.duration_ms) ? ` (${data.duration_ms} ms)` : '';
      batch(() => {
        running.value = false;
        stageText.value = '';
        if (Number.isFinite(data.state_bytes)) stateBytes.value = data.state_bytes;
        if (Number.isFinite(data.sdram_bytes)) sdramBytes.value = data.sdram_bytes;
        gainStaging.value = data.gain_staging || null;
        badgeText.value = `${summary}${durPart}`;
        badgeCls.value = testCls;
        baseStepBadge.value = {
          text: data.passed ? (testCls === 'warn' ? 'Warn' : 'PASS ✓') : 'FAIL',
          cls: testCls,
        };
        metrics.value = nextMetrics;
        checks.value = data.checks || [];
        errorCard.value = null;
        verifiedDspHash.value = currentDspHash;
      });
    },

    finishSuiteFail(errorMessage) {
      batch(() => {
        running.value = false;
        stageText.value = '';
        badgeText.value = 'ERROR';
        badgeCls.value = 'fail';
        baseStepBadge.value = { text: 'FAIL', cls: 'fail' };
        metrics.value = [];
        checks.value = null;
        errorCard.value = String(errorMessage || 'Error');
      });
    },
  };
}
