/**
 * Studio Stage-3 `.ZD2` / `.ZIC` Package Build & `REPORT.md` Gate Store (`createBuildStore`).
 */

import { batch, computed, readonly, signal } from '../../js/core/signals.js';
import { renderParsedReportHtml } from '../report-parser.js';

const BUILD_MILESTONES = Object.freeze([
  { id: 'codegen',   label: 'Faust → C',      stages: ['faust_codegen', 'postprocess'] },
  { id: 'compile',   label: 'C674x ELF',      stages: ['compile', 'assemble', 'link'] },
  { id: 'benchmark', label: 'DSP Benchmark',  stages: ['benchmark'] },
  { id: 'pack',      label: 'Pack .ZD2/.ZIC', stages: ['pack'] },
  { id: 'verify',    label: 'Verify CRC/ABI', stages: ['verify'] },
]);

function computeBuildProgress({ building, job, stageEvents, isStale, errorText }) {
  const byStage = new Map();
  let lastMessage = '';
  for (const ev of stageEvents) {
    if (!ev || !ev.stage) continue;
    byStage.set(ev.stage, ev.status || 'running');
    if (ev.message) lastMessage = ev.message;
  }

  const milestones = BUILD_MILESTONES.map((m) => {
    const statuses = m.stages.map((s) => byStage.get(s)).filter(Boolean);
    let status = 'pending';
    if (statuses.includes('failed')) {
      status = 'failed';
    } else if (statuses.includes('running')) {
      status = 'running';
    } else if (
      statuses.length > 0 &&
      statuses.every((s) => s === 'completed' || s === 'skipped' || s === 'warning')
    ) {
      status = 'done';
    } else if (statuses.length > 0) {
      status = 'running';
    }
    return { id: m.id, label: m.label, status };
  });

  // If job finished installable with no granular stage events (e.g. unit test / cached result), mark all done
  if (!building && job && job.installable && stageEvents.length === 0) {
    for (const m of milestones) m.status = 'done';
  }

  const total = milestones.length;
  const doneCount = milestones.filter((m) => m.status === 'done').length;
  const hasRunning = milestones.some((m) => m.status === 'running');
  const hasFailed = milestones.some((m) => m.status === 'failed') || Boolean(errorText);

  let pct = 0;
  let tone = 'idle';
  let headline = 'Ready — click Build .ZD2 / .ZIC to compile and verify your hardware module.';

  if (building) {
    pct = Math.min(95, Math.max(8, Math.round(((doneCount + (hasRunning ? 0.5 : 0.25)) / total) * 100)));
    tone = 'running';
    headline = lastMessage || 'Compiling C674x kernel & packaging .ZD2 / .ZIC…';
  } else if (hasFailed || (job && !job.installable && job.status !== 'running' && job.status !== 'queued')) {
    pct = Math.max(12, Math.round(((doneCount + 0.5) / total) * 100));
    tone = 'fail';
    headline = errorText || lastMessage || 'Build failed — open the build log below for details.';
  } else if (job && job.installable) {
    pct = 100;
    if (isStale) {
      tone = 'warn';
      headline = 'Effect changed since last build — rebuild .ZD2 / .ZIC before copying to pedal.';
    } else {
      tone = 'ok';
      headline = `${job.zd2_filename || '.ZD2'} verified & ready to copy to your Zoom MS Plus pedal.`;
    }
  }

  return { pct, tone, headline, milestones };
}

export function createBuildStore(initial = {}, getPackageHash = null) {
  const building = signal(Boolean(initial.building ?? false));
  const job = signal(initial.job ?? null);
  const stages = signal(Array.isArray(initial.stages) ? [...initial.stages] : []);
  const stageEvents = signal(Array.isArray(initial.stageEvents) ? [...initial.stageEvents] : []);
  const logsOpen = signal(Boolean(initial.logsOpen ?? false));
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

  const progress = computed(() =>
    computeBuildProgress({
      building: building.value,
      job: job.value,
      stageEvents: stageEvents.value,
      isStale: isStale.value,
      errorText: errorText.value,
    })
  );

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
    stageEvents: readonly(stageEvents),
    logsOpen: readonly(logsOpen),
    progress,
    gateText: readonly(gateText),
    gateCls: readonly(gateCls),
    stepBadge,
    isStale,
    builtPackageHash: readonly(builtPackageHash),
    errorText: readonly(errorText),
    reportHtml,

    // ---- Action Methods ----
    toggleLogs() {
      logsOpen.value = !logsOpen.peek();
    },

    setLogsOpen(open) {
      logsOpen.value = Boolean(open);
    },

    failInvalidId(msg) {
      batch(() => {
        building.value = false;
        job.value = null;
        stageEvents.value = [];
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
        stageEvents.value = [{ stage: 'faust_codegen', status: 'running', message: 'Starting build pipeline…' }];
        gateText.value = 'Building…';
        gateCls.value = '';
        errorText.value = null;
      });
    },

    appendStage(evt) {
      if (!evt) return;
      batch(() => {
        stages.value = [...stages.peek(), `[${evt.stage}] ${evt.status}: ${evt.message}`];
        stageEvents.value = [
          ...stageEvents.peek(),
          { stage: evt.stage, status: evt.status, message: evt.message || '' },
        ];
      });
    },

    updateJob(nextJob, done = false, pkgHash = null) {
      if (!nextJob) return;
      const rawStages = Array.isArray(nextJob.stages) ? nextJob.stages : [];
      const nextStages = rawStages.map(
        (st) => `[${st.stage}] ${st.status}: ${st.message}`
      );
      const nextStageEvents = rawStages.map((st) => ({
        stage: st.stage,
        status: st.status,
        message: st.message || '',
      }));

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
        if (nextStageEvents.length > 0) {
          stageEvents.value = nextStageEvents;
        }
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
