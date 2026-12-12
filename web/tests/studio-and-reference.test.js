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

      // Edit DSP & metadata -> marks project dirty while leaving icon & master subscribers untouched
      project.updateField({
        filename: 'XXWARMFL',
        dspCode: 'import("stdfaust.lib");\nprocess = _, _;\n',
      });
      assertEqual(project.dirty.value, true);
      assertEqual(project.packageStepBadge.value, 'XXWARMFL');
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

      // Separate testsStore & buildStore
      tests.startSuite();
      assertEqual(tests.running.value, true);
      tests.finishSuiteSuccess({
        passed: true,
        summary: '4/4 checks passed',
        duration_ms: 19,
        state_bytes: 32,
        gain_staging: { gain_db: 0, peak_out: 0.5, dac_clip_pct: 0, dc_offset: 0, bypass_gain_db: 0 },
        checks: [{ name: 'Silence Stability', status: 'ok', detail: 'Clean' }],
      });
      assertEqual(tests.stepBadge.value.text, 'PASS ✓');
      assertEqual(build.building.value, false, 'testsStore and buildStore stay decoupled');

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

      const actions = createStudioActions(
        { stores, audio: mockAudio, root: null },
        {
          storage,
          relay: fakeRelay,
          fetchFn: async (url) => {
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
