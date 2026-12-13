/**
 * Unit tests for Zoom Faust FX Studio Signal Stores (`studio/stores/*`),
 * Cross-App Shared Bench Store Parity (`createAuditionerStores` vs `createStudioStores`),
 * Studio Reactive Audio/Storage Effects & Actions, `createReferenceStore`, Highlighters,
 * Report Parser, and WebMIDI Helpers.
 */

import {
  assert,
  assertApprox,
  assertDeepEqual,
  assertEqual,
  describe,
  it,
} from './test-harness.js';
import { effect } from '../js/core/signals.js';
import { createAuditionerStores } from '../js/stores/auditioner-stores.js';
import {
  bindStudioEffects,
  createStudioActions,
  createStudioStores,
} from '../studio/stores/studio-stores.js';
import {
  computeDspBodyHash,
  parseDspDeclares,
} from '../studio/stores/project-store.js';
import { createReferenceStore } from '../studio/reference/store.js';
import { highlightC, highlightC674xAsm, highlightFaust } from '../studio/highlighter.js';
import { parseBuildReport } from '../studio/report-parser.js';
import {
  addSysExFraming,
  isChecklistComplete,
  isZoomMidiPortName,
  stripSysExFraming,
} from '../webmidi.js';

describe('Cross-app shared bench store parity (Auditioner vs Studio)', () => {
  it('produces identical telemetry, master, tempo, and sources transitions across both apps', () => {
    const aud = createAuditionerStores();
    const stu = createStudioStores();
    try {
      for (const s of [aud, stu]) {
        s.master.toggleGlobalBypass();
        s.master.setParam({ inputGainPct: 135, synthDrumBalance: 25 });
        s.tempo.tapTempo(1000);
        s.tempo.tapTempo(1500);
        s.sources.synth.selectPattern('jangle_guitar');
        s.sources.drums.selectPattern('electro808');
        s.telemetry.recordMeters({
          inL: 0.4,
          inR: 0.4,
          outL: 0.95,
          outR: 0.95,
          nanCount: 0,
          clipCount: 2,
        });
      }

      assertDeepEqual(
        aud.master.workletMasterSnapshot.value,
        stu.master.workletMasterSnapshot.value,
        'master store must transition identically in both apps'
      );
      assertEqual(aud.tempo.bpm.value, stu.tempo.bpm.value);
      assertEqual(aud.sources.synth.voice.value, stu.sources.synth.voice.value);
      assertEqual(aud.sources.drums.kit.value, stu.sources.drums.kit.value);
      assertEqual(stu.telemetry.healthClip.value, 2);
      assertEqual(stu.telemetry.healthBadge.value.text, 'CLIP (2)');
    } finally {
      aud.dispose();
      stu.dispose();
    }
  });
});

describe('Studio isolated signal stores (project, preview, tests, icon, build, pedal)', () => {
  it('transitions project draft, preview knobs, 32x32 icon undo/redo, testsStore, buildStore, and SAFETY.md modal independently', () => {
    const stores = createStudioStores();
    try {
      const { project, preview, tests, icon, build, pedal } = stores;

      let iconEffectRuns = 0;
      let masterEffectRuns = 0;
      stores.scope.run(() => {
        effect(() => {
          void icon.bitmap.value;
          iconEffectRuns++;
        });
        effect(() => {
          void stores.master.inputGainPct.value;
          masterEffectRuns++;
        });
      });
      assertEqual(iconEffectRuns, 1);
      assertEqual(masterEffectRuns, 1);

      // Edit DSP & metadata -> syncs declare lines bidirectionally while leaving icon & master untouched
      const hBefore = computeDspBodyHash('import("stdfaust.lib");\nprocess = _, _;\n');
      project.updateField({
        filename: 'XXWARMFL',
        display: 'WARM FLT',
        badge: 'WF',
        dspCode: 'import("stdfaust.lib");\nprocess = _, _;\n',
      });
      assertEqual(project.dirty.value, true);
      assertEqual(project.packageStepBadge.value, 'XXWARMFL');
      assert(
        project.dspCode.value.includes('declare zd2_filename "XXWARMFL";'),
        'updating metadata fields must patch declare headers into dspCode'
      );
      assert(project.dspCode.value.includes('declare zd2_display "WARM FLT";'));
      assert(project.dspCode.value.includes('declare zd2_badge "WF";'));
      assertEqual(
        project.dspBodyHash.value,
        hBefore,
        'cosmetic declare lines must not alter dspBodyHash'
      );

      // Editing declare directly inside dspCode updates structured project signals automatically
      project.updateField({
        dspCode:
          'declare name "CrystalVerb";\ndeclare zd2_filename "XXCRYSTL";\ndeclare zd2_display "CRYSTAL";\ndeclare zd2_badge "CV";\ndeclare zd2_intentional_aliasing "true";\nimport("stdfaust.lib");\nprocess = _, _;\n',
      });
      assertEqual(project.name.value, 'CrystalVerb');
      assertEqual(project.filename.value, 'XXCRYSTL');
      assertEqual(project.display.value, 'CRYSTAL');
      assertEqual(project.badge.value, 'CV');
      assertEqual(project.intentionalAliasing.value, true);
      assertEqual(parseDspDeclares(project.dspCode.value).intentionalAliasing, true);
      assertEqual(iconEffectRuns, 1, 'unrelated icon store must not notify');
      assertEqual(masterEffectRuns, 1, 'unrelated master store must not notify');

      // Preview compile success -> populates params & Live ✓ badge
      preview.finishCompileSuccess({
        params: [{ name: 'Gain', slot: 5, min: 0, max: 100, default: 50 }],
        wasm_size_bytes: 4096,
        state_bytes: 32,
        needs_sdram: false,
        compile_ms: 42,
        cached: false,
        kernel_c: 'void Fx_SFX_MyGain(void **instance, void **ctx) {}',
        manifest: { name: 'MyGain' },
      });
      assertEqual(preview.active.value, true);
      assertEqual(preview.paramValues.value.Gain, 50);
      assertEqual(preview.stepBadge.value.text, 'Live ✓');

      // Unified Stage-2 Verification Store (streaming sub-events + staleness tracking)
      tests.startSuite();
      assertEqual(tests.running.value, true);
      tests.applyStreamEvent({
        type: 'benchmark',
        benchmark: {
          available: true,
          status: 'pass',
          passed: true,
          dspload_pct: 14.2,
          dspload: 38.3,
          loop_type: 'SW-Pipelined',
          vliw_cycles: 19,
          safe_dsp: { passed: true, status: 'pass', errors: [], warnings: [] },
        },
      });
      tests.applyStreamEvent({
        type: 'aliasing',
        aliasing: {
          available: true,
          status: 'pass',
          passed: true,
          statuses: ['CLEAN'],
          sr_drift_db: -62.0,
          mean_alias_db: -84.0,
          peak_alias_db: -70.0,
          peak_freq_hz: 5200,
          summary: 'CLEAN · drift -62.0 dB · alias -84.0 dB',
        },
      });
      tests.applyVerificationComplete(
        {
          ok: true,
          passed: true,
          status: 'pass',
          duration_ms: 210,
          state_bytes: 32,
          sdram_bytes: 0,
          audio: {
            ok: true,
            passed: true,
            status: 'pass',
            summary: 'PASS',
            checks: [{ id: 'silence_stability', name: 'Silence Stability', status: 'pass', detail: 'Clean' }],
            gain_staging: { gain_db: 0, peak_out: 0.5, dac_clip_pct: 0, dc_offset: 0, bypass_gain_db: 0 },
          },
          benchmark: tests.benchmark.value,
          aliasing: tests.aliasing.value,
        },
        project.dspBodyHash.value
      );
      assertEqual(tests.stepBadge.value.text, '14% DSP ✓');
      assertEqual(tests.isStale.value, false);
      assertEqual(build.building.value, false, 'testsStore and buildStore stay decoupled');

      // Stage-3 build staleness vs Stage-4 pedal readiness badges
      stores.updateBuildJob(
        {
          build_id: 'b-init',
          status: 'completed',
          report_passed: true,
          installable: true,
          zd2_filename: 'XXCRYSTL.ZD2',
          zic_filename: 'XXCRYSTL.ZIC',
        },
        true
      );
      assertEqual(build.stepBadge.value.text, 'Built ✓');
      assertEqual(build.isStale.value, false);
      assertEqual(pedal.stepBadge.value.text, 'Offline');
      pedal.patchState({ connected: true });
      assertEqual(pedal.stepBadge.value.text, 'Connected');
      pedal.patchState({ autosave_off_confirmed: true, backup_completed: true });
      assertEqual(pedal.stepBadge.value.text, 'Ready ✓');

      // Changing a cosmetic icon pixel marks Stage-3 build stale WITHOUT marking Stage-2 DSP tests stale!
      icon.pushUndo();
      icon.drawPixel(2, 2, 1);
      assertEqual(tests.isStale.value, false, 'icon edit must not mark DSP verification stale');
      assertEqual(build.isStale.value, true, 'icon edit must mark packaged .ZD2 build stale');
      assertEqual(build.stepBadge.value.text, 'Stale');
      icon.undo();
      assertEqual(build.isStale.value, false);

      // Icon draw + undo + redo
      assertEqual(icon.bitmap.value[10][10], 0);
      icon.pushUndo();
      icon.drawPixel(10, 10, 1);
      assertEqual(icon.bitmap.value[10][10], 1);
      assertEqual(icon.canUndo.value, true);

      icon.undo();
      assertEqual(icon.bitmap.value[10][10], 0);
      assertEqual(icon.canRedo.value, true);
      icon.redo();
      assertEqual(icon.bitmap.value[10][10], 1);

      // SAFETY.md modal checklist gating
      pedal.openConfirmModal({
        action: 'install',
        title: 'Confirm',
        detailsText: 'XXWARMFL.ZD2',
        token: 'tok-123',
      });
      assertEqual(pedal.modalCanConfirm.value, false);
      for (const key of [
        'autosave_off_confirmed',
        'backup_confirmed',
        'unsaved_patch_only_confirmed',
        'no_power_cycle_confirmed',
      ]) {
        pedal.toggleModalCheck(key, true);
      }
      assertEqual(pedal.modalCanConfirm.value, true);

      // Shared telemetry health latch
      stores.telemetry.recordMeters({
        inL: 0.2,
        inR: 0.2,
        outL: 0.9,
        outR: 0.9,
        nanCount: 0,
        clipCount: 3,
      });
      assertEqual(stores.telemetry.healthBadge.value.text, 'CLIP (3)');
      stores.telemetry.resetHealth();
      assertEqual(stores.telemetry.healthBadge.value.text, 'OK');
    } finally {
      stores.dispose();
    }
  });

  it('computes a single next-action CTA across all 4 Studio steps and stale/error transitions', () => {
    const stores = createStudioStores();
    try {
      const { nav, project, preview, tests, icon, build, pedal, flow } = stores;

      // Step 1: initial -> Compile & Preview
      assertEqual(flow.value.actionId, 'compile-preview');
      assertEqual(flow.value.nextStepId, null);

      // After compile -> Continue to Test & Debug
      preview.finishCompileSuccess({ params: [], wasm_size_bytes: 1024, state_bytes: 16, compile_ms: 5 });
      assertEqual(preview.isStale.value, false);
      assertEqual(flow.value.actionId, 'goto-test');
      assertEqual(flow.value.nextStepId, 'test');

      // Editing DSP math marks preview stale -> pulls CTA back to Compile & Preview
      project.updateField({ dspCode: 'import("stdfaust.lib");\nprocess = *(0.25), *(0.25);\n' });
      assertEqual(preview.isStale.value, true);
      assertEqual(preview.stepBadge.value.text, 'Stale');
      assertEqual(flow.value.actionId, 'compile-preview');

      // Step 2: not run -> Run Verification; fail -> Fix in Draft; pass -> Package & Build
      nav.setStep('test');
      assertEqual(flow.value.actionId, 'run-tests');
      tests.finishSuiteFail('NaN detected');
      assertEqual(flow.value.actionId, 'goto-draft');
      assertEqual(flow.value.nextStepId, 'draft');
      tests.finishSuiteSuccess({ passed: true, summary: 'PASS', checks: [] }, project.dspBodyHash.value);
      assertEqual(flow.value.actionId, 'goto-package');
      assertEqual(flow.value.nextStepId, 'package');

      // Step 3 (Package): metadata & icon -> Continue to Build
      nav.setStep('package');
      assertEqual(flow.value.actionId, 'goto-build');
      assertEqual(flow.value.nextStepId, 'build');

      // Step 4 (Build): no build -> Build .ZD2; progress tracks milestones & logs default closed; fresh build -> Continue to Copy to Pedal; icon edit -> Rebuild
      nav.setStep('build');
      assertEqual(flow.value.actionId, 'build-zd2');
      assertEqual(build.logsOpen.value, false);
      assertEqual(build.progress.value.pct, 0);
      build.startBuild();
      build.appendStage({ stage: 'faust_codegen', status: 'completed', message: 'OK' });
      build.appendStage({ stage: 'postprocess', status: 'completed', message: 'OK' });
      build.appendStage({ stage: 'compile', status: 'running', message: 'Compiling with cl6x' });
      assert(build.progress.value.pct > 20 && build.progress.value.pct < 80);
      assertEqual(build.progress.value.milestones[0].status, 'done');
      assertEqual(build.progress.value.milestones[1].status, 'running');
      build.toggleLogs();
      assertEqual(build.logsOpen.value, true);
      build.toggleLogs();
      assertEqual(build.logsOpen.value, false);

      stores.updateBuildJob({ build_id: 'b-flow', status: 'completed', installable: true, zd2_filename: 'XXTEST.ZD2' }, true);
      assertEqual(build.progress.value.pct, 100);
      assertEqual(build.progress.value.tone, 'ok');
      assertEqual(flow.value.actionId, 'goto-deploy');
      assertEqual(flow.value.nextStepId, 'deploy');
      icon.pushUndo();
      icon.drawPixel(1, 1, 1);
      assertEqual(flow.value.actionId, 'build-zd2');
      assertEqual(build.progress.value.tone, 'warn');
      icon.undo();
      assertEqual(flow.value.actionId, 'goto-deploy');

      // Step 5 (Copy to Pedal): linear Gate 1 -> Gate 2 (Web MIDI -> Safe Connect) -> Gate 3 (Backup) -> Gate 4 (Install)
      nav.setStep('deploy');
      assertEqual(flow.value.deployGate, 2);
      assertEqual(flow.value.actionId, 'open-webmidi');
      pedal.markWebMidiReady(true);
      assertEqual(flow.value.actionId, 'safe-connect');
      pedal.patchState({ connected: true, autosave_off_confirmed: true });
      assertEqual(flow.value.deployGate, 3);
      assertEqual(flow.value.actionId, 'backup-pedal');
      pedal.patchState({ backup_completed: true });
      assertEqual(flow.value.deployGate, 4);
      assertEqual(flow.value.actionId, 'install-zd2');
      pedal.markInstalled('b-flow');
      assertEqual(flow.value.deployGate, 5);
      assertEqual(flow.value.actionId, 'none');

      // Rescue lock overrides deploy CTA
      pedal.setRescueLock(true, 'SysEx mismatch');
      assertEqual(flow.value.actionId, 'rescue-pedal');
    } finally {
      stores.dispose();
    }
  });
});

describe('Studio reactive effects & actions (reusing shared audio driver & bench actions)', () => {
  it('syncs Studio draft to storage, posts live preview params & bench master, and handles 423 Rescue Lock', async () => {
    const memStorage = new Map();
    const storage = {
      getItem: (k) => memStorage.get(k) ?? null,
      setItem: (k, v) => memStorage.set(k, v),
    };
    const audioCalls = [];
    const mockAudio = {
      isReady: () => true,
      ensureStarted: async () => {},
      postMaster: (m) => audioCalls.push(['master', m.globalBypass]),
      syncMixBuses: () => audioCalls.push(['mixBuses']),
      setSampleLoop: (l) => audioCalls.push(['loop', l]),
      postSlotParam: (id, slot, coeff) => audioCalls.push(['param', id, slot, coeff]),
      postSlotBpm: (id, bpm) => audioCalls.push(['bpm', id, bpm]),
      loadRawWasmSlot: (buf, meta) => audioCalls.push(['loadWasm', meta.slug, meta.params.length]),
      clearSlots: () => audioCalls.push(['clearSlots']),
      resetAllAudio: () => audioCalls.push(['panic']),
      triggerTestSignal: async (k) => audioCalls.push(['signal', k]),
    };

    const stores = createStudioStores();
    try {
      bindStudioEffects(stores, mockAudio, storage);

      const fakeRelay = {
        ws: { readyState: 1 },
        attachUnloadGuard: () => {},
        detachUnloadGuard: () => {},
        setTransferActive: () => {},
        connectWebSocket: async () => {},
      };

      let verifyCalls = 0;
      const actions = createStudioActions(
        { stores, audio: mockAudio, root: null },
        {
          storage,
          relay: fakeRelay,
          fetchFn: async (url) => {
            if (url === '/api/capabilities') {
              return {
                ok: true,
                status: 200,
                json: async () => ({
                  faust_available: true,
                  zig_available: true,
                  ti_cgt_available: true,
                  direct_midi_available: false,
                }),
              };
            }
            if (url === '/api/verify') {
              verifyCalls++;
              return {
                ok: true,
                status: 200,
                headers: { get: () => 'application/json' },
                json: async () => ({
                  ok: true,
                  passed: true,
                  status: 'pass',
                  state_bytes: 16,
                  sdram_bytes: 0,
                  audio: { ok: true, passed: true, status: 'pass', summary: 'PASS', checks: [] },
                  aliasing: { available: true, status: 'pass', passed: true, statuses: ['CLEAN'] },
                  benchmark: { available: true, status: 'pass', passed: true, dspload_pct: 8.5, dspload: 23 },
                }),
              };
            }
            if (url === '/api/pedal/confirm-token') {
              return {
                ok: true,
                status: 200,
                json: async () => ({ confirmation_token: 'tok-xyz' }),
              };
            }
            if (url === '/api/pedal/install') {
              return {
                ok: false,
                status: 423,
                json: async () => ({
                  detail: { message: 'SysEx verification mismatch — DO NOT POWER CYCLE' },
                }),
              };
            }
            return { ok: true, status: 200, json: async () => ({}) };
          },
        }
      );

      await actions.boot();

      // Moving to Test & Debug automatically runs verification once
      assertEqual(verifyCalls, 0);
      stores.nav.setStep('test');
      await new Promise((r) => setTimeout(r, 0));
      assertEqual(verifyCalls, 1, 'entering Test & Debug tab must auto-trigger verification');
      assertEqual(stores.tests.isStale.value, false);

      // Visiting Package and returning to Test without DSP math changes skips redundant re-run
      stores.nav.setStep('package');
      stores.nav.setStep('test');
      await new Promise((r) => setTimeout(r, 0));
      assertEqual(verifyCalls, 1, 'fresh verification must not re-run on tab revisit');

      // Editing DSP math marks verification stale -> returning to Test auto-triggers again
      stores.nav.setStep('draft');
      stores.project.updateField({ dspCode: 'import("stdfaust.lib");\nprocess = *(0.5), *(0.5);\n' });
      assertEqual(stores.tests.isStale.value, true);
      stores.nav.setStep('test');
      await new Promise((r) => setTimeout(r, 0));
      assertEqual(verifyCalls, 2, 'stale verification must auto-run when returning to Test & Debug');

      // Updating project writes draft to localStorage automatically via reactive effect
      stores.project.updateField({ name: 'WarmFlt' });
      assert(memStorage.size === 1, 'draft must be persisted to storage');

      // Preview knob delta posts to mockAudio.postSlotParam('studio-draft', ...)
      stores.preview.finishCompileSuccess({
        params: [{ name: 'Drive', slot: 5, min: 0, max: 100, default: 40, curve: 'linear' }],
        wasm_size_bytes: 2048,
        state_bytes: 24,
        compile_ms: 10,
      });
      audioCalls.length = 0;
      stores.preview.setParam('Drive', 72);
      assertEqual(audioCalls.length, 1);
      assertEqual(audioCalls[0][0], 'param');
      assertEqual(audioCalls[0][1], 'studio-draft');
      assertEqual(audioCalls[0][2], 5);
      assertApprox(audioCalls[0][3], 0.72);

      // Shared bench diagnostic signal works through Studio action controller
      audioCalls.length = 0;
      await actions.triggerTestSignal('impulse');
      assertDeepEqual(audioCalls, [['signal', 'impulse']]);

      // Install flow encountering HTTP 423 engages Rescue Lock banner
      stores.updateBuildJob(
        {
          build_id: 'b-1',
          installable: true,
          zd2_filename: 'XXWARMFL.ZD2',
          zic_filename: 'XXWARMFL.ZIC',
          dspload: 24,
        },
        true
      );
      await actions.requestPedalInstall();
      assertEqual(stores.pedal.confirmModal.value.open, true);
      assertEqual(stores.pedal.confirmModal.value.token, 'tok-xyz');

      await actions.executePedalMutation();
      assertEqual(stores.pedal.rescueLocked.value, true);
      assert(stores.pedal.rescueReason.value.includes('DO NOT POWER CYCLE'));
    } finally {
      stores.dispose();
    }
  });
});

describe('referenceStore, highlighters, report-parser, and webmidi helpers', () => {
  it('filters Reference rows reactively, highlights Faust/C/Asm, parses REPORT.md, and frames SysEx messages', () => {
    const refStore = createReferenceStore();
    try {
      assertEqual(refStore.countLabel.value, 'Showing all');
      refStore.setQuery('hbargraph');
      assertEqual(refStore.allowed.value.length, 0);
      assert(refStore.blocked.value.length >= 2);
    } finally {
      refStore.dispose();
    }

    assert(highlightFaust('import("stdfaust.lib");').includes('hl-kw'));
    assert(highlightC('void Fx_SFX_Gain(void **ctx)').includes('hl-macro'));
    assert(highlightC674xAsm('    SPLOOP 2').includes('hl-kw'));

    const parsed = parseBuildReport({
      dspload: 13.5,
      stages: [
        {
          stage: 'benchmark',
          status: 'completed',
          message: 'SW-Pipelined: 18 VLIW cyc | gain=+0.0 dB',
        },
      ],
      report_text:
        '# Build report: XXGAIN\n- CLEAN-ROOM scaffold\n- container: CRC 0x1234ABCD, envelope invariants OK\n',
    });
    assertEqual(parsed.loopType, 'SW-Pipelined');
    assertEqual(parsed.vliwCycles, 18);
    assertEqual(parsed.cleanroom, true);
    assertEqual(parsed.envelopeOk, true);

    assert(isZoomMidiPortName('ZOOM MS Plus Series MIDI 1'));
    assert(!isZoomMidiPortName('Generic USB MIDI'));
    assertDeepEqual(stripSysExFraming([0xf0, 0x52, 0x00, 0xf7]), [0x52, 0x00]);
    assertDeepEqual(Array.from(addSysExFraming([0x52, 0x00])), [0xf0, 0x52, 0x00, 0xf7]);
    assert(!isChecklistComplete({ autosave_off_confirmed: true }));
  });
});
