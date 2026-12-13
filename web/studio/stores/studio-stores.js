/**
 * Studio Root Store Graph, Reactive Audio/Storage Effects & Action Controller
 * (`createStudioStores`, `bindStudioEffects`, `createStudioActions`).
 *
 * Composes shared Bench stores (`telemetry`, `master`, `tempo`, `sources`) with
 * Studio-specific stores (`nav`, `project`, `preview`, `tests`, `icon`, `build`, `pedal`).
 */

import { paramToCoeff } from '../../js/core/dsp-params.js';
import { batch, computed, effect, effectScope, signal } from '../../js/core/signals.js';
import {
  bindBenchAudioEffects,
  createBenchActions,
  createBenchStores,
} from '../../js/stores/bench-stores.js';
import { WebMidiRelayClient } from '../../webmidi.js';
import { ICON_HEIGHT, ICON_WIDTH } from '../core/icon-bitmap.js';
import {
  buildAgentAuthoringPrompt,
  compileBrowserFaust,
  downloadIconPng,
  downloadTextFile,
  runBrowserDspTests,
} from '../core/serverless-faust.js';
import { STUDIO_STEPS, createStudioNavStore } from './nav-store.js';
import {
  DEFAULT_DSP,
  DRAFT_STORAGE_KEY,
  createProjectStore,
  fnv1aHex,
} from './project-store.js';
import { createPreviewStore } from './preview-store.js';
import { createTestsStore } from './tests-store.js';
import { ICON_TOOLS, createIconStore } from './icon-store.js';
import { createBuildStore } from './build-store.js';
import { createPedalStore } from './pedal-store.js';

export { DEFAULT_DSP, DRAFT_STORAGE_KEY, ICON_TOOLS, STUDIO_STEPS };

function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function saveStudioDraftToStorage(storage, draftPayload, iconBitmap) {
  if (!storage) return;
  try {
    storage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({
        ...draftPayload,
        iconBitmap,
      })
    );
  } catch {}
}

export function createStudioStores(initial = {}) {
  const scope = effectScope();
  const bench = createBenchStores({
    ...initial,
    sources: {
      synth: { voice: 'acid_saw', pattern: 'acid1', extrasOpen: true },
      ...(initial.sources || {}),
    },
  });

  const nav = createStudioNavStore(initial.nav);
  const project = createProjectStore(initial.project);
  const preview = createPreviewStore(initial.preview, project);
  const tests = createTestsStore(initial.tests, project);
  const icon = createIconStore(initial.icon);
  const packageHash = computed(() => {
    const bmpBits = icon.bitmap.value.map((r) => r.join('')).join('');
    return fnv1aHex(`${project.dspCode.value}\n::icon::${bmpBits}`);
  });
  const exportedPackageHash = signal(initial.exportedPackageHash ?? null);
  const build = createBuildStore(initial.build, () => packageHash.value);
  const pedal = createPedalStore(build, initial.pedal);

  const copyBtnModel = computed(() => {
    const tab = nav.activeEditorTab.value;
    const hasC = tab === 'c' && Boolean(preview.kernelC.value);
    const hasAsm = tab === 'asm' && Boolean(preview.asmText.value);
    return {
      visible: hasC || hasAsm,
      label: nav.copyToast.value ? 'Copied ✓' : hasAsm ? 'Copy Asm' : 'Copy C',
    };
  });

  /**
   * Single source of truth for the Studio's next-action visual hierarchy.
   * Ensures exactly ONE primary CTA is highlighted at any moment.
   */
  const flow = computed(() => {
    const step = nav.activeStep.value;
    const isServerless = pedal.serverlessMode.value;
    const curJob = build.job.value;
    const pedalUi = pedal.uiModel.value;

    const draftDone =
      preview.active.value && !preview.isStale.value && !project.diagnostic.value;
    const testDone =
      !tests.running.value &&
      Boolean(tests.verifiedDspHash.value) &&
      !tests.isStale.value &&
      (tests.badgeCls.value === 'ok' || tests.badgeCls.value === 'warn');
    const buildFresh =
      Boolean(curJob && curJob.installable) && !build.isStale.value && !build.building.value;
    const buildDone = isServerless
      ? exportedPackageHash.value === packageHash.value
      : buildFresh;
    const idValid = /^[0-9a-fA-F]{8}$/.test((project.id.value || '').trim().replace(/^0x/i, ''));
    const packageDone =
      Boolean(project.filename.value.trim()) &&
      idValid &&
      (buildDone || step === 'build' || step === 'deploy');
    const deployDone = !isServerless && buildFresh && pedalUi.isInstalled;

    const stepDone = {
      draft: draftDone,
      test: testDone,
      package: packageDone,
      build: buildDone,
      deploy: deployDone,
    };

    // Determine active hardware gate in Step 5 (1..4, or 5 when installed)
    let deployGate = 1;
    if (buildFresh) {
      if (!pedalUi.isConnectedReady) deployGate = 2;
      else if (!pedalUi.isBackedUp) deployGate = 3;
      else if (!pedalUi.isInstalled) deployGate = 4;
      else deployGate = 5;
    }

    let actionId = 'none';
    let nextStepId = null;
    let hint = '';

    if (step === 'draft') {
      if (preview.compiling.value) {
        actionId = 'none';
        hint = 'Compiling Faust DSP to WebAssembly…';
      } else if (project.diagnostic.value) {
        actionId = 'compile-preview';
        hint = 'Fix the diagnostic above, then click Compile & Preview.';
      } else if (!preview.active.value) {
        actionId = 'compile-preview';
        hint = 'Compile your Faust DSP (Ctrl+S) to audition live audio & pedal knobs.';
      } else if (preview.isStale.value) {
        actionId = 'compile-preview';
        hint = 'DSP edited — recompile to hear your latest changes.';
      } else {
        actionId = 'goto-test';
        nextStepId = 'test';
        hint = 'WASM preview is live & up to date. Continue to Test & Debug.';
      }
    } else if (step === 'test') {
      if (tests.running.value) {
        actionId = 'none';
        hint = 'Running verification checks…';
      } else if (tests.isStale.value) {
        actionId = 'run-tests';
        hint = isServerless
          ? 'DSP edited — re-run browser audio checks.'
          : 'DSP edited — re-run verification to update headroom, aliasing & DSP load.';
      } else if (tests.badgeCls.value === 'fail' || Boolean(tests.errorCard.value)) {
        actionId = 'goto-draft';
        nextStepId = 'draft';
        hint = 'Verification failed — return to Draft & Audition to fix the DSP.';
      } else if (!tests.verifiedDspHash.value) {
        actionId = 'run-tests';
        hint = isServerless
          ? 'Run browser audio checks to verify silence, gain staging & stability.'
          : 'Run verification to check headroom, aliasing & C674x DSP load.';
      } else {
        actionId = 'goto-package';
        nextStepId = 'package';
        hint =
          tests.badgeCls.value === 'warn'
            ? 'Passed with warnings — review meters or continue to Package.'
            : 'All verification checks passed. Continue to Package.';
      }
    } else if (step === 'package') {
      if (!idValid && !isServerless) {
        actionId = 'next-id';
        hint = 'DIY Effect ID must be 8 hex digits — click Next Free to assign one.';
      } else {
        actionId = 'goto-build';
        nextStepId = 'build';
        hint =
          !isServerless && build.isStale.value
            ? 'Metadata or icon edited — continue to Build to rebuild .ZD2 / .ZIC.'
            : 'Metadata & 1-bit icon stay synced to your .dsp. Continue to Build.';
      }
    } else if (step === 'build') {
      if (isServerless) {
        if (!buildDone) {
          actionId = 'export-dsp';
          hint = 'Download your synced .dsp file (and icons) to build locally.';
        } else {
          actionId = 'goto-deploy';
          nextStepId = 'deploy';
          hint = 'Effect files exported. Continue to Copy to Pedal for CLI / Podman steps.';
        }
      } else if (build.building.value) {
        actionId = 'none';
        hint = 'Building signed .ZD2 / .ZIC container…';
      } else if (!buildFresh) {
        actionId = 'build-zd2';
        hint = build.isStale.value
          ? 'Effect changed since last build — rebuild .ZD2 / .ZIC.'
          : 'Compile your C674x ELF and pack the signed .ZD2 / .ZIC container.';
      } else {
        actionId = 'goto-deploy';
        nextStepId = 'deploy';
        hint = 'Signed .ZD2 / .ZIC verified & ready. Continue to Copy to Pedal.';
      }
    } else if (step === 'deploy') {
      if (isServerless) {
        actionId = 'export-dsp';
        hint = 'Download your .dsp & icons, then run the Podman or CLI commands below.';
      } else if (pedal.rescueLocked.value) {
        actionId = 'rescue-pedal';
        hint = 'DO NOT POWER CYCLE — run Rescue now to verify FLST_SEQ.ZT2.';
      } else if (build.building.value) {
        actionId = 'none';
        hint = 'Building .ZD2 / .ZIC container…';
      } else if (deployGate === 1) {
        actionId = 'deploy-build';
        hint = build.isStale.value
          ? 'Step 1: Rebuild your edited .ZD2 / .ZIC container before flashing.'
          : 'Step 1: Build a verified .ZD2 / .ZIC container first.';
      } else if (deployGate === 2) {
        if (pedalUi.needsWebMidi && !pedalUi.webMidiReady) {
          actionId = 'open-webmidi';
          hint = 'Step 2: Open Browser Web MIDI access, then click Safe Connect.';
        } else {
          actionId = 'safe-connect';
          hint = 'Step 2: Connect your Zoom MS Plus pedal and confirm Autosave OFF.';
        }
      } else if (deployGate === 3) {
        actionId = 'backup-pedal';
        hint = 'Step 3: Back up FLST_SEQ.ZT2 before installing any effect.';
      } else if (deployGate === 4) {
        actionId = 'install-zd2';
        hint = 'Step 4: All safety gates passed — ready to install .ZD2 to your pedal.';
      } else {
        actionId = 'none';
        hint = 'Installed & verified on pedal! Test in an unsaved patch slot.';
      }
    }

    return {
      actionId,
      nextStepId,
      hint,
      stepDone,
      deployGate,
    };
  });

  return {
    ...bench,
    nav,
    project,
    preview,
    tests,
    icon,
    build,
    pedal,
    packageHash,
    copyBtnModel,
    flow,
    scope,
    dispose: () => scope.dispose(),

    markServerlessExported() {
      exportedPackageHash.value = packageHash.peek();
    },

    // ---- Cross-Store Coordinated Action Methods ----
    hydrateDraft(raw) {
      if (!raw) return;
      batch(() => {
        project.hydrateDraft(raw);
        if (Array.isArray(raw.iconBitmap)) {
          icon.hydrateBitmap(raw.iconBitmap);
        }
      });
    },

    applyLoadedEffect(data) {
      batch(() => {
        project.applyLoadedEffect(data);
        preview.clearParamValues();
        if (Array.isArray(data?.icon_bitmap)) {
          icon.loadEffectBitmap(data.icon_bitmap);
        }
      });
    },

    applyTemplate(templateId) {
      let applied = false;
      batch(() => {
        applied = project.applyTemplate(templateId);
        if (applied) {
          preview.clearParamValues();
        }
      });
      return applied;
    },

    hydrateSamples(samplesList) {
      batch(() => {
        project.setCatalogSamples(samplesList);
        bench.sources.sample.hydrateDefaultUrl(samplesList);
      });
    },

    updateBuildJob(job, done = false) {
      batch(() => {
        build.updateJob(job, done, packageHash.peek());
        preview.applyBuildJobArtifacts(job);
      });
    },
  };
}

/**
 * Registers reactive `effect()`s for Studio:
 *  - Shared bench master/mix-bus/loop sync (`bindBenchAudioEffects`)
 *  - Draft project + 32x32 OLED icon bitmap `localStorage` persistence
 *  - Live `'studio-draft'` preview knob & BPM `AudioWorklet` delta sync
 */
export function bindStudioEffects(stores, audio, storage = null) {
  const targetStorage = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);

  return stores.scope.run(() => {
    bindBenchAudioEffects(stores, audio);

    let firstStorage = true;
    effect(() => {
      const payload = stores.project.draftPersistPayload.value;
      const bmp = stores.icon.bitmap.value;
      if (firstStorage) {
        firstStorage = false;
        return;
      }
      saveStudioDraftToStorage(targetStorage, payload, bmp);
    });

    let prevParamVals = stores.preview.paramValues.peek();
    let prevBpm = stores.tempo.bpm.peek();
    let firstPreview = true;

    effect(() => {
      const isActive = stores.preview.active.value;
      const paramVals = stores.preview.paramValues.value;
      const bpm = stores.tempo.bpm.value;

      if (firstPreview) {
        firstPreview = false;
        prevParamVals = paramVals;
        prevBpm = bpm;
        return;
      }

      const oldVals = prevParamVals;
      const oldBpm = prevBpm;
      prevParamVals = paramVals;
      prevBpm = bpm;

      if (!isActive || !audio.isReady()) return;

      if (paramVals !== oldVals) {
        for (const p of stores.preview.params.peek()) {
          const cur = paramVals[p.name];
          const old = oldVals[p.name];
          if (cur !== undefined && cur !== old) {
            if (p.address && typeof audio.setExternalParam === 'function') {
              audio.setExternalParam(p.address, cur);
            } else {
              audio.postSlotParam('studio-draft', p.slot, paramToCoeff(p, cur));
            }
          }
        }
      }
      if (bpm !== oldBpm) {
        audio.postSlotBpm('studio-draft', bpm);
      }
    });
  });
}

export function createStudioActions({ stores, audio, root = null }, deps = {}) {
  const { nav, project, preview, tests, icon, build, pedal, tempo } = stores;
  const {
    fetchFn = (...args) => fetch(...args),
    storage = typeof window !== 'undefined' ? window.localStorage : null,
    promptFn = (msg, def) => window.prompt(msg, def),
    createEventSource = (url) => new EventSource(url),
    rng = Math.random,
    relay = new WebMidiRelayClient({
      onLog: (m) => pedal.appendLog(m.message, m.level || 'info'),
      onStatus: (st) => {
        pedal.patchState(st);
        if (st.rescue_locked) {
          pedal.setRescueLock(true, st.rescue_reason);
        } else {
          pedal.setRescueLock(false);
        }
      },
      onRescueLock: (reason) => pedal.setRescueLock(true, reason),
    }),
  } = deps;

  const benchActions = createBenchActions({ bench: stores, audio }, deps);
  let cachedPedalLib = '';
  let staticEffectsBySlug = new Map();

  async function hydrateServerlessCatalog() {
    try {
      const [fxResp, tplResp, zoomResp, audResp] = await Promise.all([
        fetchFn('./dist/studio/effects.json').catch(() => null),
        fetchFn('./dist/studio/templates.json').catch(() => null),
        fetchFn('./dist/studio/pedal.lib').catch(() => null),
        fetchFn('./dist/effects.json').catch(() => null),
      ]);
      if (fxResp && fxResp.ok) {
        const data = await fxResp.json();
        const list = data.effects || [];
        staticEffectsBySlug = new Map(list.map((e) => [e.slug, e]));
        project.setCatalogEffects(list);
      }
      if (tplResp && tplResp.ok) {
        const data = await tplResp.json();
        project.setCatalogTemplates(data.templates || []);
      }
      if (zoomResp && zoomResp.ok) {
        cachedPedalLib = await zoomResp.text();
      }
      if (audResp && audResp.ok) {
        const data = await audResp.json();
        if (Array.isArray(data.samples)) {
          stores.hydrateSamples(data.samples);
        }
      }
    } catch {}
  }

  async function refreshEffectsList() {
    try {
      const resp = await fetchFn('/api/effects');
      if (!resp.ok) return;
      const data = await resp.json();
      project.setCatalogEffects(data.effects || []);
    } catch {}
  }

  async function refreshTemplatesList() {
    try {
      const resp = await fetchFn('/api/templates');
      if (!resp.ok) return;
      const data = await resp.json();
      project.setCatalogTemplates(data.templates || []);
    } catch {}
  }

  async function refreshSamplesList() {
    try {
      const resp = await fetchFn('/api/samples');
      if (!resp.ok) return;
      const data = await resp.json();
      stores.hydrateSamples(data.samples || []);
    } catch {}
  }

  async function allocateNextFreeId({ fromDevice = true } = {}) {
    try {
      const resp = await fetchFn(
        `/api/pedal/next-id?group=7&from_device=${fromDevice ? 'true' : 'false'}`
      );
      if (!resp.ok) return;
      const data = await resp.json();
      if (data.id) {
        project.assignNextId(data.id);
        pedal.appendLog(`Assigned next free DIY ID ${data.id} (checked ${data.source}).`);
      }
    } catch {}
  }

  async function compilePreview() {
    batch(() => {
      project.clearDiagnostic();
      preview.startCompile();
    });
    try {
      await audio.ensureStarted();
      if (pedal.serverlessMode.peek()) {
        const res = await compileBrowserFaust(project.dspCode.peek(), audio.getAudioContext(), {
          pedalLibCode: cachedPedalLib,
          dspName: project.name.peek().trim() || 'studio_draft',
        });
        if (!res.ok) {
          batch(() => {
            project.setDiagnostic(res);
            preview.finishCompileFail(
              `Compile failed at [${res.stage || 'faust'}]. See diagnostic banner above.`
            );
          });
          return;
        }
        preview.finishCompileSuccess(
          {
            params: res.params,
            kernel_c: '',
            asm_text: '',
            state_bytes: 0,
          },
          project.dspBodyHash.peek()
        );
        audio.attachExternalInsertNode(res.node);
        const curVals = preview.paramValues.peek();
        for (const p of res.params) {
          const val = curVals[p.name] ?? p.default;
          if (p.address) audio.setExternalParam(p.address, val);
        }
        return;
      }

      const resp = await fetchFn('/api/preview/wasm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dsp_code: project.dspCode.peek(),
          name: project.name.peek().trim() || 'MyGain',
          manifest: project.manifestOverride.peek(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        const diag =
          data.ok === false
            ? data
            : { stage: 'preview', message: data.detail || 'Preview compile failed' };
        batch(() => {
          project.setDiagnostic(diag);
          preview.finishCompileFail(
            `Compile failed at [${data.stage || 'error'}]. See diagnostic banner above.`
          );
        });
        return;
      }

      preview.finishCompileSuccess(data, project.dspBodyHash.peek());
      const wasmBytes = base64ToUint8Array(data.wasm_base64);
      const curVals = preview.paramValues.peek();
      const paramsPayload = (data.params || []).map((p) => {
        const click = curVals[p.name] ?? p.default;
        return { slot: p.slot, coeff: paramToCoeff(p, click) };
      });
      audio.loadRawWasmSlot(wasmBytes.buffer, {
        slotId: 'studio-draft',
        slug: project.slug.peek() || 'draft',
        params: paramsPayload,
        bpm: tempo.bpm.peek(),
      });
    } catch (err) {
      batch(() => {
        project.setDiagnostic({ stage: 'network', message: String(err?.message || err) });
        preview.finishCompileFail(`Preview error: ${err?.message || err}`);
      });
    }
  }

  async function requestPedalConfirmation({ action, title, detailsText }) {
    try {
      const tokenResp = await fetchFn('/api/pedal/confirm-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, target: detailsText }),
      });
      const tokenData = await tokenResp.json();
      pedal.openConfirmModal({
        action,
        title,
        detailsText,
        token: tokenData.confirmation_token,
      });
    } catch (err) {
      pedal.appendLog(err?.message || String(err), 'error');
    }
  }

  let autoVerifyBound = false;
  let bootPromise = null;

  async function runVerification() {
    if (tests.running.peek()) return;
    const curDspHash = project.dspBodyHash.peek();
    batch(() => {
      project.clearDiagnostic();
      tests.startSuite(
        pedal.serverlessMode.peek()
          ? 'Running browser WebAudio sanity checks…'
          : 'Compiling C674x kernel & running verification suite…'
      );
    });
    try {
      if (pedal.serverlessMode.peek()) {
        const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const data = await runBrowserDspTests(project.dspCode.peek(), {
          pedalLibCode: cachedPedalLib,
          dspName: project.name.peek().trim() || 'studio_test',
        });
        if (!data.ok) {
          tests.finishSuiteFail(data.error || 'Browser DSP test failed');
        } else {
          const elapsed = Math.round(
            (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
          );
          tests.finishSuiteSuccess({ ...data, duration_ms: elapsed }, curDspHash);
        }
        return;
      }

      const canStream = typeof ReadableStream !== 'undefined' && typeof TextDecoder !== 'undefined';
      const resp = await fetchFn('/api/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: canStream ? 'text/event-stream' : 'application/json',
        },
        body: JSON.stringify({
          dsp_code: project.dspCode.peek(),
          name: project.name.peek().trim() || 'MyGain',
          manifest: project.manifestOverride.peek(),
          include_heavy_aliasing: tests.heavyAliasing.peek(),
          stream: canStream,
        }),
      });

      const ctype = resp.headers?.get?.('content-type') || '';
      if (resp.ok && ctype.includes('text/event-stream') && resp.body?.getReader) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const parts = buf.split('\n\n');
          buf = parts.pop() || '';
          for (const chunk of parts) {
            const line = chunk
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!line) continue;
            const ev = JSON.parse(line.slice(5).trim());
            if (ev.type === 'error') {
              project.setDiagnostic(ev);
            }
            tests.applyStreamEvent(ev, curDspHash);
            if (ev.type === 'benchmark' && ev.benchmark?.audio_dis_text) {
              preview.applyBuildJobArtifacts({
                audio_dis_text: ev.benchmark.audio_dis_text,
                dspload: ev.benchmark.dspload,
              });
            } else if (ev.type === 'complete') {
              preview.applyBuildJobArtifacts({
                audio_dis_text: ev.audio_dis_text,
                kernel_c_text: ev.kernel_c,
                dspload: ev.benchmark?.dspload,
              });
            }
          }
        }
        return;
      }

      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        const diag =
          data.ok === false
            ? data
            : { stage: 'verify', message: data.detail || 'Verification failed' };
        batch(() => {
          project.setDiagnostic(diag);
          tests.finishSuiteFail(data.message || data.detail || 'Error');
        });
        return;
      }
      if (data.audio && typeof data.audio === 'object') {
        tests.applyVerificationComplete(data, curDspHash);
        preview.applyBuildJobArtifacts({
          audio_dis_text: data.audio_dis_text,
          kernel_c_text: data.kernel_c,
          dspload: data.benchmark?.dspload,
        });
      } else {
        tests.finishSuiteSuccess(data, curDspHash);
      }
    } catch (err) {
      tests.finishSuiteFail(String(err?.message || err));
    }
  }

  function bindAutoVerifyOnTestTab() {
    if (autoVerifyBound) return;
    autoVerifyBound = true;
    let prevStep = null;
    stores.scope.run(() => {
      effect(() => {
        const step = nav.activeStep.value;
        const enteredTest = step === 'test' && prevStep !== 'test';
        prevStep = step;
        if (!enteredTest) return;

        const maybeRun = () => {
          if (nav.activeStep.peek() !== 'test') return;
          if (tests.running.peek()) return;
          if (!tests.verifiedDspHash.peek() || tests.isStale.peek()) {
            void runVerification();
          }
        };

        if (bootPromise) {
          void bootPromise.finally(maybeRun);
        } else {
          maybeRun();
        }
      });
    });
  }

  return {
    ...benchActions,

    boot() {
      try {
        const raw = storage?.getItem(DRAFT_STORAGE_KEY);
        if (raw) {
          stores.hydrateDraft(JSON.parse(raw));
        }
      } catch {}

      bootPromise = (async () => {
        try {
          const capResp = await fetchFn('/api/capabilities');
          if (!capResp.ok) throw new Error('No local studio API');
          const caps = await capResp.json();
          pedal.setCapabilities(caps);
          await Promise.all([
            refreshEffectsList(),
            refreshTemplatesList(),
            refreshSamplesList(),
            allocateNextFreeId({ fromDevice: false }),
          ]);
        } catch {
          pedal.setServerlessMode();
          await hydrateServerlessCatalog();
        }
      })();

      bindAutoVerifyOnTestTab();
      return bootPromise;
    },

    async loadEffect(slug) {
      try {
        if (pedal.serverlessMode.peek()) {
          const item = staticEffectsBySlug.get(slug);
          if (!item) throw new Error(`Effect '${slug}' not found in static catalog`);
          const wasActive = preview.active.peek();
          stores.applyLoadedEffect(item);
          if (wasActive) await compilePreview();
          return;
        }
        const resp = await fetchFn(`/api/effects/${encodeURIComponent(slug)}`);
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.detail || 'Failed to load effect');
        const wasActive = preview.active.peek();
        stores.applyLoadedEffect(data);
        if (wasActive) await compilePreview();
      } catch (err) {
        project.setDiagnostic({ stage: 'load', message: String(err?.message || err) });
      }
    },

    async selectTemplate(templateId) {
      const wasActive = preview.active.peek();
      const ok = stores.applyTemplate(templateId);
      if (ok && wasActive) {
        await compilePreview();
      }
    },

    async saveProject(forcePromptSlug = false) {
      if (pedal.serverlessMode.peek()) {
        const slug =
          project.slug.peek() ||
          (project.name.peek().trim() || 'custom_fx').toLowerCase().replace(/[^a-z0-9_-]+/g, '') ||
          'custom_fx';
        downloadTextFile(`${slug}.dsp`, project.dspCode.peek(), 'text/plain;charset=utf-8');
        return;
      }
      let curSlug = project.slug.peek();
      if (!curSlug || forcePromptSlug) {
        const suggested = (project.name.peek().trim() || 'custom_fx')
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '');
        const entered = promptFn('Save effect under folder slug (effects/<slug>/):', suggested);
        if (!entered) return;
        curSlug = String(entered).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '');
        if (!curSlug) return;
      }
      try {
        const resp = await fetchFn(`/api/effects/${encodeURIComponent(curSlug)}/save`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dsp_code: project.dspCode.peek(),
            manifest: project.manifestOverride.peek(),
            icon_bitmap: icon.bitmap.peek(),
          }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.detail || 'Save failed');
        project.markSaved(data.slug);
        await refreshEffectsList();
      } catch (err) {
        project.setDiagnostic({ stage: 'save', message: String(err?.message || err) });
      }
    },

    compilePreview,

    stopPreview() {
      audio.clearSlots();
      preview.stop();
    },

    randomizePreviewParams() {
      preview.randomizeParams(rng);
    },

    async copyEditorTab() {
      const code =
        nav.activeEditorTab.peek() === 'asm' ? preview.asmText.peek() : preview.kernelC.peek();
      if (!code || typeof navigator === 'undefined' || !navigator.clipboard) return;
      try {
        await navigator.clipboard.writeText(code);
        nav.setCopyToast(true);
        setTimeout(() => nav.setCopyToast(false), 1200);
      } catch {}
    },

    jumpToLine(lineNum) {
      const num = Number(lineNum);
      nav.setEditorTab('dsp');
      if (!num || num < 1 || !root) return;
      const ta = root.querySelector('#dspEditor');
      if (!ta) return;
      const lines = ta.value.split('\n');
      const idx = Math.min(lines.length - 1, num - 1);
      let start = 0;
      for (let i = 0; i < idx; i++) start += lines[i].length + 1;
      ta.focus();
      ta.setSelectionRange(start, start + lines[idx].length);
      ta.scrollTop = Math.max(0, idx * 18.125 - 80);
      const gutter = root.querySelector('#editorGutter');
      const hl = root.querySelector('#dspHighlight');
      if (gutter) gutter.scrollTop = ta.scrollTop;
      if (hl) hl.scrollTop = ta.scrollTop;
    },

    async copyAgentPrompt() {
      const promptText = buildAgentAuthoringPrompt({
        name: project.name.peek(),
        filename: project.filename.peek(),
        dspCode: project.dspCode.peek(),
        diagnostic: project.diagnostic.peek(),
      });
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        try {
          await navigator.clipboard.writeText(promptText);
          nav.setCopyToast(true);
          setTimeout(() => nav.setCopyToast(false), 1400);
        } catch {}
      }
      return promptText;
    },

    downloadDspFile() {
      const slug =
        project.slug.peek() ||
        (project.name.peek().trim() || 'custom_fx').toLowerCase().replace(/[^a-z0-9_-]+/g, '') ||
        'custom_fx';
      downloadTextFile(`${slug}.dsp`, project.dspCode.peek(), 'text/plain;charset=utf-8');
      stores.markServerlessExported();
    },

    downloadIconPngs() {
      const bmp = icon.bitmap.peek();
      downloadIconPng(bmp, 'icon_72x97.png', 72, 97);
      downloadIconPng(bmp, 'icon_102x128.png', 102, 128);
    },

    async importDspFile(file) {
      if (!file) return;
      try {
        const text = await file.text();
        project.updateField({ dspCode: text });
      } catch (err) {
        project.setDiagnostic({ stage: 'import', message: String(err?.message || err) });
      }
    },

    runVerification,

    runNativeTests() {
      return runVerification();
    },

    async toggleIntentionalAliasing(checked) {
      project.updateField({ intentionalAliasing: Boolean(checked) });
      if (!pedal.serverlessMode.peek() && tests.aliasing.peek()) {
        await runVerification();
      }
    },

    async toggleHeavyAliasing(checked) {
      tests.setHeavyAliasing(Boolean(checked));
      if (!pedal.serverlessMode.peek() && tests.aliasing.peek()) {
        await runVerification();
      }
    },

    importIconPng(file) {
      if (!file || typeof Image === 'undefined') return;
      const img = new Image();
      img.onload = () => {
        const tmp = document.createElement('canvas');
        tmp.width = ICON_WIDTH;
        tmp.height = ICON_HEIGHT;
        const tctx = tmp.getContext('2d');
        tctx.fillStyle = '#fff';
        tctx.fillRect(0, 0, ICON_WIDTH, ICON_HEIGHT);
        tctx.drawImage(img, 0, 0, ICON_WIDTH, ICON_HEIGHT);
        const data = tctx.getImageData(0, 0, ICON_WIDTH, ICON_HEIGHT).data;
        const bmp = Array.from({ length: ICON_HEIGHT }, () => Array(ICON_WIDTH).fill(0));
        for (let y = 0; y < ICON_HEIGHT; y++) {
          for (let x = 0; x < ICON_WIDTH; x++) {
            const idx = (y * ICON_WIDTH + x) * 4;
            const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
            bmp[y][x] = lum < 140 ? 1 : 0;
          }
        }
        icon.importBitmap(bmp);
        URL.revokeObjectURL(img.src);
      };
      img.src = URL.createObjectURL(file);
    },

    async startBuild() {
      const rawId = project.id.peek().trim();
      const fxIdVal = (rawId || '07001000').replace(/^0x/i, '');
      if (!/^[0-9a-fA-F]{8}$/.test(fxIdVal)) {
        build.failInvalidId(
          `DIY Effect ID '${rawId}' must be 8 hex digits (e.g. 07001000). Click "Next Free".`
        );
        return;
      }

      build.startBuild();
      try {
        const resp = await fetchFn('/api/build', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dsp_code: project.dspCode.peek(),
            name: project.name.peek().trim() || 'MyGain',
            manifest: project.manifestOverride.peek(),
            icon_bitmap: icon.bitmap.peek(),
            run_benchmark: true,
            async_mode: true,
          }),
        });
        const job = await resp.json();
        if (!resp.ok) throw new Error(job.detail || 'Build start failed');
        stores.updateBuildJob(job, false);

        const es = createEventSource(`/api/build/${job.build_id}/events`);
        es.onmessage = (evt) => {
          const payload = JSON.parse(evt.data);
          if (payload.type === 'done' && payload.job) {
            stores.updateBuildJob(payload.job, true);
            es.close();
          } else if (payload.stage) {
            build.appendStage(payload);
          }
        };
        es.onerror = () => {
          es.close();
          stores.updateBuildJob(build.job.peek() || job, true);
        };
      } catch (err) {
        build.failBuild(err?.message || String(err));
      }
    },

    // ---- Zoom MS Plus Pedal Actions ----
    allocateNextId() {
      return allocateNextFreeId({ fromDevice: pedal.connected.peek() });
    },

    async setMidiTransport(mode) {
      try {
        const resp = await fetchFn('/api/pedal/transport', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode }),
        });
        const data = await resp.json();
        if (resp.ok && data.pedal) {
          pedal.patchState(data.pedal);
          pedal.appendLog(`MIDI transport mode set to: ${mode}`);
        }
      } catch (err) {
        pedal.appendLog(err?.message || String(err), 'error');
      }
    },

    async openWebMidi() {
      try {
        const ports = await relay.openMidiPorts();
        await relay.connectWebSocket();
        pedal.markWebMidiReady(true);
        pedal.appendLog(`Web MIDI ready: ${ports.inputName}`);
      } catch (err) {
        pedal.appendLog(err?.message || String(err), 'error');
      }
    },

    async connectPedal() {
      try {
        if (
          !relay.ws ||
          (typeof WebSocket !== 'undefined' && relay.ws.readyState !== WebSocket.OPEN)
        ) {
          await relay.connectWebSocket().catch(() => {});
        }
        const resp = await fetchFn('/api/pedal/connect', { method: 'POST' });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.detail || 'Connect failed');
        pedal.patchState({
          connected: data.connected,
          autosave_off_confirmed: data.autosave_off_confirmed,
        });
        pedal.appendLog(
          `Connected: ${data.identity_printable || 'Zoom MS+'} (Autosave OFF verified)`
        );
        await allocateNextFreeId({ fromDevice: true });
      } catch (err) {
        pedal.appendLog(err?.message || String(err), 'error');
      }
    },

    async backupPedal() {
      relay.attachUnloadGuard();
      relay.setTransferActive(true);
      try {
        const resp = await fetchFn('/api/pedal/backup', { method: 'POST' });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.detail || 'Backup failed');
        pedal.patchState({ backup_completed: true });
        pedal.appendLog(`Backup complete (${data.files_count} files).`);
      } catch (err) {
        pedal.appendLog(err?.message || String(err), 'error');
      } finally {
        relay.setTransferActive(false);
        relay.detachUnloadGuard();
      }
    },

    requestPedalInstall() {
      const job = build.job.peek();
      if (!job || !job.installable) return Promise.resolve();
      return requestPedalConfirmation({
        action: 'install',
        title: 'Confirm Safe .ZD2 Install',
        detailsText:
          `Build ID: ${job.build_id}\n` +
          `Effect File: ${job.zd2_filename}\n` +
          `Icon File: ${job.zic_filename}\n` +
          `Required Free Margin: >= 100 KB (never < 32 KB)`,
      });
    },

    requestPedalUninstall() {
      const job = build.job.peek();
      if (!job) return Promise.resolve();
      return requestPedalConfirmation({
        action: 'uninstall',
        title: 'Confirm Safe .ZD2 Uninstall',
        detailsText: `Build ID: ${job.build_id}\nEffect File: ${job.zd2_filename}`,
      });
    },

    async executePedalMutation() {
      const modal = pedal.confirmModal.peek();
      const job = build.job.peek();
      pedal.closeConfirmModal();
      if (!job || !modal.action) return;

      const endpoint =
        modal.action === 'install' ? '/api/pedal/install' : '/api/pedal/uninstall';
      relay.attachUnloadGuard();
      relay.setTransferActive(true);
      try {
        const resp = await fetchFn(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            build_id: job.build_id,
            confirmation_token: modal.token,
            checklist: modal.checklist,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          if (resp.status === 423) {
            pedal.setRescueLock(true, data.detail?.message || data.detail);
          }
          throw new Error(data.detail?.message || data.detail || `${modal.action} failed`);
        }
        if (modal.action === 'install') {
          pedal.markInstalled(job.build_id);
          pedal.appendLog(`Installed ${data.filename} (${data.effect_id}) & verified!`);
        } else {
          pedal.markInstalled(null);
          pedal.appendLog(`Uninstalled ${data.filename} & verified!`);
        }
      } catch (err) {
        pedal.appendLog(err?.message || String(err), 'error');
      } finally {
        relay.setTransferActive(false);
        relay.detachUnloadGuard();
      }
    },

    async rescuePedal() {
      relay.attachUnloadGuard();
      relay.setTransferActive(true);
      try {
        const resp = await fetchFn('/api/pedal/rescue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ write_back: false }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.detail?.message || data.detail || 'Rescue failed');
        pedal.setRescueLock(false);
        pedal.appendLog('Rescue succeeded: FLST_SEQ.ZT2 verified intact.');
      } catch (err) {
        pedal.appendLog(err?.message || String(err), 'error');
      } finally {
        relay.setTransferActive(false);
        relay.detachUnloadGuard();
      }
    },
  };
}
