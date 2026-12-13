/**
 * Studio Stage-3 `.ZD2` / `.ZIC` Package Build & `REPORT.md` Gate Store (`createBuildStore`).
 */

import { batch, computed, readonly, signal } from '../../js/core/signals.js';
import { renderParsedReportHtml } from '../report-parser.js';

export function createBuildStore(initial = {}, getPackageHash = null) {
  const building = signal(Boolean(initial.building ?? false));
  const job = signal(initial.job ?? null);
  const stages = signal(Array.isArray(initial.stages) ? [...initial.stages] : []);
  const gateText = signal(initial.gateText ?? 'No build');
  const gateCls = signal(initial.gateCls ?? '');
  const baseStepBadge = signal(initial.stepBadge ?? { text: 'No build', cls: '' });
  const builtPackageHash = signal(initial.builtPackageHash ?? null);
  const errorText = signal(initial.errorText ?? null);

  const isStale = computed(() => {
    const bHash = builtPackageHash.value;
    if (!bHash || typeof getPackageHash !== 'function') return false;
    return bHash !== getPackageHash();
  });

  const stepBadge = computed(() => {
    if (building.value) return { text: 'Building…', cls: '' };
    const base = baseStepBadge.value;
    if (isStale.value && job.value && job.value.installable) {
      return { text: 'Stale', cls: 'warn' };
    }
    return base;
  });

  const reportHtml = computed(() => {
    const curJob = job.value;
    const err = errorText.value;
    if (err && !curJob) return `<div class="test-check-card fail"><div class="test-check-title"><span>Build Error</span><span>FAIL</span></div><div class="test-check-detail mono">${err}</div></div>`;
    return renderParsedReportHtml(curJob);
  });

  return {
    building: readonly(building),
    job: readonly(job),
    stages: readonly(stages),
    gateText: readonly(gateText),
    gateCls: readonly(gateCls),
    stepBadge,
    isStale,
    builtPackageHash: readonly(builtPackageHash),
    errorText: readonly(errorText),
    reportHtml,

    // ---- Action Methods ----
    failInvalidId(msg) {
      batch(() => {
        building.value = false;
        job.value = null;
        gateText.value = 'Invalid ID';
        gateCls.value = 'fail';
        baseStepBadge.value = { text: 'Invalid ID', cls: 'fail' };
        errorText.value = String(msg || 'Invalid DIY Effect ID');
      });
    },

    startBuild() {
      batch(() => {
        building.value = true;
        stages.value = ['Packaging .ZD2 / .ZIC container…'];
        gateText.value = 'Building…';
        gateCls.value = '';
        errorText.value = null;
      });
    },

    appendStage(evt) {
      if (!evt) return;
      stages.value = [...stages.peek(), `[${evt.stage}] ${evt.status}: ${evt.message}`];
    },

    updateJob(nextJob, done = false, pkgHash = null) {
      if (!nextJob) return;
      const nextStages = (nextJob.stages || []).map(
        (st) => `[${st.stage}] ${st.status}: ${st.message}`
      );

      let nextGateText = 'FAIL (non-installable)';
      let nextGateCls = 'fail';
      let nextStepBadge = { text: 'FAIL', cls: 'fail' };

      if (nextJob.installable) {
        const dl = Number(nextJob.dspload);
        const dlText =
          Number.isFinite(dl) && dl > 0
            ? `${((dl / 270) * 100).toFixed(1)}% (${dl} / 270)`
            : '?';
        nextGateText = `PASS (${nextJob.zd2_filename || '.ZD2'} · DSP ${dlText})`;
        nextGateCls = 'ok';
        nextStepBadge = {
          text: 'Built ✓',
          cls: 'ok',
        };
      } else if (nextJob.status === 'running' || nextJob.status === 'queued') {
        nextGateText = 'Building…';
        nextGateCls = '';
        nextStepBadge = { text: 'Building…', cls: '' };
      }

      batch(() => {
        building.value = !done && (nextJob.status === 'running' || nextJob.status === 'queued');
        job.value = nextJob;
        stages.value = nextStages;
        gateText.value = nextGateText;
        gateCls.value = nextGateCls;
        baseStepBadge.value = nextStepBadge;
        if (done && nextJob.installable && pkgHash) {
          builtPackageHash.value = pkgHash;
        }
        errorText.value = null;
      });
    },

    failBuild(err) {
      batch(() => {
        building.value = false;
        gateText.value = 'Error';
        gateCls.value = 'fail';
        baseStepBadge.value = { text: 'Error', cls: 'fail' };
        errorText.value = String(err || 'Build error');
      });
    },
  };
}
