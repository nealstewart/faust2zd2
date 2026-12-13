/**
 * Studio Kernel-Exact WASM Preview, Compiled C/Asm Viewers & Live Faust Knobs Store
 * (`createPreviewStore`).
 */

import { batch, computed, readonly, signal } from '../../js/core/signals.js';
import { highlightC, highlightC674xAsm, highlightJson } from '../highlighter.js';
import { buildLineGutter } from './project-store.js';

export function createPreviewStore(initial = {}, projectStore = null) {
  const compiling = signal(Boolean(initial.compiling ?? false));
  const active = signal(Boolean(initial.active ?? false));
  const statusText = signal(
    initial.statusText ??
      'Ready — press Compile & Preview (Ctrl+S) to run the exact C674x kernel in WebAssembly.'
  );
  const baseStepBadge = signal(initial.stepBadge ?? { text: 'Ready', cls: '' });
  const compiledDspHash = signal(initial.compiledDspHash ?? null);
  const params = signal(Array.isArray(initial.params) ? [...initial.params] : []);
  const paramValues = signal({ ...(initial.paramValues || {}) });
  const kernelC = signal(initial.kernelC ?? '');
  const kernelMeta = signal(initial.kernelMeta ?? '');
  const manifestObj = signal(initial.manifestObj ?? null);
  const asmText = signal(initial.asmText ?? '');
  const asmMeta = signal(initial.asmMeta ?? '');

  const isStale = computed(() => {
    const h = compiledDspHash.value;
    if (!h || !projectStore || !projectStore.dspBodyHash) return false;
    return h !== projectStore.dspBodyHash.value;
  });

  const stepBadge = computed(() => {
    if (compiling.value) return { text: 'Compiling…', cls: '' };
    if (active.value && isStale.value) return { text: 'Stale', cls: 'warn' };
    return baseStepBadge.value;
  });

  const compiledCModel = computed(() => {
    const c = kernelC.value;
    return {
      gutter: buildLineGutter(c || '1'),
      highlightedHtml: c
        ? highlightC(c)
        : 'Run Compile &amp; Preview (Ctrl+S) to inspect the generated C674x kernel.',
    };
  });

  const asmModel = computed(() => {
    const asm = asmText.value;
    return {
      gutter: buildLineGutter(asm || '1'),
      highlightedHtml: asm
        ? highlightC674xAsm(asm)
        : 'Run Verification (Step 2) or Build .ZD2 / .ZIC (Step 3) to inspect the compiled TI C674x VLIW disassembly (*.audio.dis).',
    };
  });

  const manifestModel = computed(() => {
    const m = manifestObj.value;
    return {
      highlightedHtml: m
        ? highlightJson(JSON.stringify(m, null, 2))
        : 'Run Compile &amp; Preview (Ctrl+S) to inspect the generated manifest.json.',
    };
  });

  return {
    compiling: readonly(compiling),
    active: readonly(active),
    statusText: readonly(statusText),
    stepBadge,
    isStale,
    compiledDspHash: readonly(compiledDspHash),
    params: readonly(params),
    paramValues: readonly(paramValues),
    kernelC: readonly(kernelC),
    kernelMeta: readonly(kernelMeta),
    manifestObj: readonly(manifestObj),
    asmText: readonly(asmText),
    asmMeta: readonly(asmMeta),
    compiledCModel,
    asmModel,
    manifestModel,

    // ---- Action Methods ----
    clearParamValues() {
      if (Object.keys(paramValues.peek()).length > 0) {
        paramValues.value = {};
      }
    },

    startCompile() {
      batch(() => {
        compiling.value = true;
        statusText.value = 'Compiling Faust → C674x kernel → Zig wasm32…';
      });
    },

    finishCompileSuccess(data, currentDspHash = null) {
      const nextParams = data.params || [];
      const curVals = paramValues.peek();
      const nextVals = {};
      for (const pr of nextParams) {
        nextVals[pr.name] = Object.prototype.hasOwnProperty.call(curVals, pr.name)
          ? curVals[pr.name]
          : pr.default;
      }
      const kb = ((data.wasm_size_bytes || 0) / 1024).toFixed(1);
      const resolvedHash =
        currentDspHash ?? (projectStore?.dspBodyHash ? projectStore.dspBodyHash.peek() : null);
      batch(() => {
        compiling.value = false;
        active.value = true;
        compiledDspHash.value = resolvedHash;
        params.value = nextParams;
        paramValues.value = nextVals;
        kernelC.value = data.kernel_c || '';
        kernelMeta.value = data.state_bytes ? `(${data.state_bytes} B${data.needs_sdram ? ' · SDRAM' : ''})` : '';
        if (data.audio_dis_text) {
          asmText.value = data.audio_dis_text;
        }
        if (data.manifest) manifestObj.value = data.manifest;
        statusText.value = `Active (${data.compile_ms} ms${data.cached ? ' cached' : ''} · ${data.state_bytes} B state · ${kb} KB WASM). Play any source above to audition.`;
        baseStepBadge.value = { text: 'Live ✓', cls: 'ok' };
      });
    },

    finishCompileFail(nextStatusText) {
      batch(() => {
        compiling.value = false;
        statusText.value = String(nextStatusText || 'Preview compile failed');
        baseStepBadge.value = { text: 'Error', cls: 'fail' };
      });
    },

    stop() {
      batch(() => {
        active.value = false;
        statusText.value = 'Preview stopped (audio sources pass dry to output).';
        baseStepBadge.value = { text: 'Stopped', cls: '' };
      });
    },

    setParam(paramName, val) {
      const cur = paramValues.peek();
      if (cur[paramName] === val) return;
      paramValues.value = { ...cur, [paramName]: val };
    },

    setParamValues(nextMap) {
      paramValues.value = { ...(nextMap || {}) };
    },

    resetParams() {
      const list = params.peek();
      if (list.length === 0) return;
      const nextVals = {};
      for (const pr of list) {
        nextVals[pr.name] = pr.default;
      }
      paramValues.value = nextVals;
    },

    randomizeParams(rng = Math.random) {
      const list = params.peek();
      if (list.length === 0) return;
      const nextVals = {};
      for (const pr of list) {
        const min = pr.min ?? 0;
        const max = pr.max ?? 100;
        nextVals[pr.name] = Math.floor(min + rng() * (max - min + 1));
      }
      paramValues.value = nextVals;
    },

    applyBuildJobArtifacts(job) {
      if (!job) return;
      batch(() => {
        if (job.audio_dis_text) {
          const dl = Number(job.dspload);
          asmText.value = job.audio_dis_text;
          asmMeta.value =
            Number.isFinite(dl) && dl > 0 ? `(DSP ${((dl / 270) * 100).toFixed(1)}%)` : '';
        }
        if (job.kernel_c_text && !kernelC.peek()) {
          kernelC.value = job.kernel_c_text;
          kernelMeta.value = '(from build)';
        }
      });
    },
  };
}
