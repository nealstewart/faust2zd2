/**
 * Studio C674x Build Job & REPORT.md Gate Store (`createBuildStore` — Step 4: Build & Pedal).
 */

import { batch, computed, readonly, signal } from '../../js/core/signals.js';
import { renderParsedReportHtml } from '../report-parser.js';

export function createBuildStore(initial = {}) {
  const building = signal(Boolean(initial.building ?? false));
  const job = signal(initial.job ?? null);
  const stages = signal(Array.isArray(initial.stages) ? [...initial.stages] : []);
  const gateText = signal(initial.gateText ?? 'No build');
  const gateCls = signal(initial.gateCls ?? '');
  const stepBadge = signal(initial.stepBadge ?? { text: 'No build', cls: '' });
  const errorText = signal(initial.errorText ?? null);

  const reportHtml = computed(() => {
    const curJob = job.value;
    const err = errorText.value;
    if (err && !curJob) return err;
    return renderParsedReportHtml(curJob);
  });

  return {
    building: readonly(building),
    job: readonly(job),
    stages: readonly(stages),
    gateText: readonly(gateText),
    gateCls: readonly(gateCls),
    stepBadge: readonly(stepBadge),
    errorText: readonly(errorText),
    reportHtml,

    // ---- Action Methods ----
    failInvalidId(msg) {
      batch(() => {
        building.value = false;
        job.value = null;
        gateText.value = 'Invalid ID';
        gateCls.value = 'fail';
        errorText.value = String(msg || 'Invalid DIY Effect ID');
      });
    },

    startBuild() {
      batch(() => {
        building.value = true;
        stages.value = ['Starting isolated C674x build…'];
        errorText.value = null;
      });
    },

    appendStage(evt) {
      if (!evt) return;
      stages.value = [...stages.peek(), `[${evt.stage}] ${evt.status}: ${evt.message}`];
    },

    updateJob(nextJob, done = false) {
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
        nextGateText = `PASS (installable · DSP ${dlText})`;
        nextGateCls = 'ok';
        nextStepBadge = {
          text:
            Number.isFinite(dl) && dl > 0
              ? `DSP ${((dl / 270) * 100).toFixed(0)}% ✓`
              : 'PASS ✓',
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
        stepBadge.value = nextStepBadge;
        errorText.value = null;
      });
    },

    failBuild(err) {
      batch(() => {
        building.value = false;
        gateText.value = 'Error';
        gateCls.value = 'fail';
        errorText.value = String(err || 'Build error');
      });
    },
  };
}
