/**
 * Unit tests for Minimal Local Signals Runtime (`js/core/signals.js`),
 * Shared FP & DSP Helpers (`js/core/fp.js`, `js/core/dsp-params.js`),
 * Shared Bench Stores (`telemetryStore`, `masterStore`, `tempoStore`, `sourcesStore`),
 * and Auditioner Stores (`catalogStore`, per-slot `chainStore`, `auditionerUiStore`).
 */

import {
  assert,
  assertApprox,
  assertDeepEqual,
  assertEqual,
  describe,
  it,
} from './test-harness.js';
import {
  batch,
  computed,
  effect,
  effectScope,
  isSignal,
  readonly,
  signal,
  untracked,
} from '../js/core/signals.js';
import { clamp, memoizeLast, pipe } from '../js/core/fp.js';
import {
  computeKnobSvgGeometry,
  formatDspload,
  formatKnobValue,
  formatTime,
  knobNormToVal,
  knobValToNorm,
  paramToCoeff,
} from '../js/core/dsp-params.js';
import { createTelemetryStore } from '../js/stores/telemetry-store.js';
import { createMasterStore } from '../js/stores/master-store.js';
import { createTempoStore } from '../js/stores/tempo-store.js';
import { createSourcesStore } from '../js/stores/sources-store.js';
import { createAuditionerStores } from '../js/stores/auditioner-stores.js';

export const MOCK_CATALOG = {
  sampleRate: 44100,
  blockFrames: 16,
  samples: [
    { id: 'ebm.wav', label: 'EBM Bass Synth (Dry)', url: 'dist/samples/ebm.wav', bytes: 1024 },
  ],
  effects: [
    {
      slug: 'dreamvb',
      name: 'MidiVerb2',
      display: 'MIDIVB 2',
      badge: 'MV',
      filename: 'XXMIDIVB',
      zd2: 'XXMIDIVB.ZD2',
      description: '16-bit bloom reverb',
      credits: '',
      dspload: 54,
      category: 'Reverb / Space',
      wasmUrl: 'dist/wasm/dreamvb.wasm',
      wasmBytes: 8192,
      iconUrl: 'dist/icons/dreamvb.png',
      params: [
        { index: 0, name: 'Mix', slot: 5, min: 0, max: 100, default: 50, curve: 'linear' },
        { index: 1, name: 'Level', slot: 6, min: 0, max: 100, default: 80, curve: 'stock_vol' },
      ],
    },
    {
      slug: 'datdesk',
      name: 'DatDesk',
      display: 'DAT DESK',
      badge: 'DD',
      filename: 'XXDATDSK',
      zd2: 'XXDATDSK.ZD2',
      description: 'Console preamp & converter',
      credits: 'thammer',
      dspload: 27,
      category: 'Drive / Dirt',
      wasmUrl: 'dist/wasm/datdesk.wasm',
      wasmBytes: 6144,
      iconUrl: 'dist/icons/datdesk.png',
      params: [
        { index: 0, name: 'Trim', slot: 5, min: 0, max: 100, default: 25, curve: 'linear' },
        { index: 1, name: 'Level', slot: 6, min: 0, max: 100, default: 80, curve: 'stock_vol' },
      ],
    },
    {
      slug: 'stutrtch',
      name: 'StutRtch',
      display: 'STUT RTCH',
      badge: 'SR',
      filename: 'XXSTUTRT',
      zd2: 'XXSTUTRT.ZD2',
      description: 'Momentary stutter ratchet',
      dspload: 30,
      category: 'Glitch / Pitch',
      wasmUrl: 'dist/wasm/stutrtch.wasm',
      wasmBytes: 5120,
      iconUrl: '',
      params: [
        {
          index: 0,
          name: 'Mode',
          slot: 5,
          min: 0,
          max: 1,
          default: 1,
          values: ['LATCH', 'UNLATCH'],
          footswitchToggle: true,
        },
        {
          index: 1,
          name: 'Time',
          slot: 6,
          min: 0,
          max: 497,
          default: 120,
          timeSync: { min_ms: 10, max_ms: 500, notes: ['1/16', '1/8', '1/4'] },
        },
      ],
    },
  ],
};

describe('js/core/signals, fp & dsp-params', () => {
  it('evaluates diamond computed graphs glitch-free, coalesces batch(), and enforces readonly() signals', () => {
    const a = signal(1);
    const b = computed(() => a.value * 2);
    const c = computed(() => a.value + 10);
    let dComputes = 0;
    const d = computed(() => {
      dComputes++;
      return `${b.value}:${c.value}`;
    });

    const observed = [];
    const scope = effectScope();
    scope.run(() => {
      effect(() => {
        observed.push(d.value);
      });
    });

    assertDeepEqual(observed, ['2:11']);
    assertEqual(dComputes, 1);

    // Updating `a` pushes through diamond (a -> b, a -> c -> d) in one glitch-free step
    a.value = 5;
    assertDeepEqual(observed, ['2:11', '10:15']);
    assertEqual(dComputes, 2);

    // batch() coalesces multiple mutations and untracked() avoids subscribing
    const extra = signal(100);
    let effectRuns = 0;
    let cleanups = 0;
    scope.run(() => {
      effect(() => {
        effectRuns++;
        void a.value;
        void untracked(() => extra.value);
        return () => {
          cleanups++;
        };
      });
    });
    assertEqual(effectRuns, 1);
    extra.value = 200;
    assertEqual(effectRuns, 1, 'untracked signal write must not re-trigger effect');

    batch(() => {
      a.value = 6;
      a.value = 7;
      a.value = 8;
    });
    assertEqual(effectRuns, 2, 'batch() must flush dependent effect once');
    assertEqual(cleanups, 1);

    // readonly() blocks direct external writes
    const ro = readonly(a);
    assert(isSignal(ro));
    let threw = false;
    try {
      ro.value = 999;
    } catch {
      threw = true;
    }
    assert(threw, 'assigning to readonly(signal).value must throw');
    assertEqual(a.peek(), 8);

    // effectScope.dispose() tears down all registered effects and runs cleanups
    scope.dispose();
    assertEqual(cleanups, 2);
    a.value = 42;
    assertEqual(effectRuns, 2, 'disposed scope effects must never re-run');
  });

  it('computes FP helpers, stock_vol curves, DSP load percentages, timeSync formatting, and knob SVG geometry', () => {
    assertEqual(pipe((x) => x + 2, (x) => x * 3)(4), 18);
    assertEqual(clamp(0, 100, 145), 100);

    let runs = 0;
    const fn = memoizeLast((x, y) => [x, y], (x, y) => {
      runs++;
      return x + y;
    });
    assertEqual(fn(2, 3), 5);
    assertEqual(fn(2, 3), 5);
    assertEqual(runs, 1);

    assertApprox(paramToCoeff({ curve: 'stock_vol', max: 100 }, 80), 1.0);
    assertApprox(paramToCoeff({ curve: 'stock_vol', max: 100 }, 100), 1.5);
    assertApprox(paramToCoeff({ curve: 'linear', max: 100 }, 25), 0.25);
    assertEqual(formatDspload(54), 'DSP 20.0% (54 / 270)');
    assertEqual(formatTime(125), '2:05');

    const tsParam = {
      min: 0,
      max: 493,
      timeSync: { min_ms: 10, max_ms: 500, notes: ['1/16', '1/8', '1/4'] },
    };
    assertEqual(formatKnobValue(tsParam, 90, 120), '100 ms');
    assertEqual(formatKnobValue(tsParam, 492, 120), '1/8 (250ms)');
    const norm = knobValToNorm(tsParam, 90);
    assertApprox(knobNormToVal(tsParam, norm), 90, 2);

    const g0 = computeKnobSvgGeometry(0);
    const g1 = computeKnobSvgGeometry(1);
    assertEqual(g0.arcPath, '');
    assert(g1.arcPath.startsWith('M '), 'full knob sweep must produce SVG arc path');
  });
});

describe('Shared bench signal stores (telemetryStore, masterStore, tempoStore, sourcesStore)', () => {
  it('transitions shared telemetry, master, tempo, synth, drums, and sources stores via action methods', () => {
    const telemetry = createTelemetryStore();
    let meterUpdates = 0;
    const disposeMeters = effect(() => {
      void telemetry.meters.value;
      meterUpdates++;
    });
    assertEqual(meterUpdates, 1);
    telemetry.recordMeters({ inL: 0.5, inR: 0.5, outL: 0.4, outR: 0.4 });
    assertEqual(meterUpdates, 2);
    telemetry.recordMeters({ inL: 0.5, inR: 0.5, outL: 0.4, outR: 0.4 });
    assertEqual(meterUpdates, 2, 'identical quantized meter peaks must skip signal notification');
    disposeMeters();

    const master = createMasterStore();
    master.toggleGlobalBypass();
    assertEqual(master.globalBypass.value, true);
    master.setSynthDrumBalance(0);
    assertEqual(master.balanceLabel.value, 'SYN');
    master.resetSynthDrumBalance();
    assertEqual(master.balanceLabel.value, '50/50');

    const tempo = createTempoStore();
    tempo.tapTempo(1000);
    tempo.tapTempo(1400);
    assertEqual(tempo.bpm.value, 150);

    const sources = createSourcesStore({
      lastPausedSources: { synth: true, drums: false, sample: false },
    });
    sources.synth.selectCombo('jangle_guitar');
    assertEqual(sources.synth.voice.value, 'guitar');
    assertEqual(sources.synth.pattern.value, 'jangle_guitar');
    assertEqual(sources.synth.activeComboId.value, 'jangle_guitar');

    // Selecting a pattern alone keeps the current voice independent
    sources.synth.selectPattern('sh101');
    assertEqual(sources.synth.voice.value, 'guitar');
    assertEqual(sources.synth.pattern.value, 'sh101');
    assertEqual(sources.synth.activeComboId.value, '__custom__');

    sources.synth.selectCombo('sh101_funk');
    assertEqual(sources.synth.voice.value, 'sh101');
    assertEqual(sources.synth.pattern.value, 'sh101');

    sources.drums.selectPattern('electro808');
    assertEqual(sources.drums.kit.value, '808');
    sources.drums.selectKit('909');
    assertEqual(sources.drums.pattern.value, 'techno909');

    // Starting any source clears lastPausedSources automatically
    sources.synth.setPlaying(true);
    assertEqual(sources.synth.playing.value, true);
    assertEqual(sources.lastPausedSources.value, null);
  });
});

describe('Auditioner catalogStore & per-slot chainStore', () => {
  it('hydrates catalog, filters effects, and isolates per-slot signal updates from sibling slots', () => {
    const stores = createAuditionerStores();
    try {
      stores.hydrateCatalog(MOCK_CATALOG, []);

      assertEqual(stores.chain.slots.value.length, 2, 'detroit_mv2_lux builds dreamvb + datdesk');
      assertEqual(stores.chain.slots.value[0].slug, 'dreamvb');
      assertEqual(stores.chain.slots.value[1].slug, 'datdesk');
      assertEqual(stores.chain.slots.value[1].values[0], 18, 'preset override Trim=18 applied');
      assertEqual(stores.sources.sample.selectedUrl.value, 'dist/samples/ebm.wav');
      assertEqual(stores.chain.chainSummary.value, 'IN → MIDIVB 2 → DAT DESK → OUT');
      assertEqual(stores.catalog.filteredEffects.value.length, 3);

      // Per-slot signal isolation: mutating Slot 0 does NOT notify Slot 1!
      const [slot0Sig, slot1Sig] = stores.chain.slotSignals.value;
      let slot0Runs = 0;
      let slot1Runs = 0;
      stores.scope.run(() => {
        effect(() => {
          void slot0Sig.value;
          slot0Runs++;
        });
        effect(() => {
          void slot1Sig.value;
          slot1Runs++;
        });
      });
      assertEqual(slot0Runs, 1);
      assertEqual(slot1Runs, 1);

      stores.chain.setSlotParam(slot0Sig.id, 0, 88);
      assertEqual(slot0Runs, 2, 'mutated slot signal notifies its subscriber');
      assertEqual(slot1Runs, 1, 'untouched sibling slot signal must NOT fire');

      // Filtering catalog does not touch chain signals
      stores.catalog.setCategory('Drive / Dirt');
      assertEqual(stores.catalog.filteredEffects.value.length, 1);
      stores.catalog.setCategory('All');
      stores.catalog.setSearchQuery('thammer');
      assertEqual(stores.catalog.filteredEffects.value[0].slug, 'datdesk');
    } finally {
      stores.dispose();
    }
  });

  it('handles momentary UNLATCH footswitches and slot reordering via action methods', () => {
    const stores = createAuditionerStores();
    try {
      stores.hydrateCatalog(MOCK_CATALOG, []);
      stores.chain.addEffectSlot({ slug: 'stutrtch', replaceAll: false, insertIndex: 1 });

      assertEqual(stores.chain.slots.value.length, 3);
      const stut = stores.chain.slots.value[1];
      assertEqual(stut.slug, 'stutrtch');
      assertEqual(stut.bypassed, true, 'UNLATCH momentary effect starts bypassed');

      stores.chain.setSlotBypass(stut.id, false);
      assertEqual(stores.chain.slots.value[1].bypassed, false);
      stores.chain.setSlotParam(stut.id, 0, 0);
      assertEqual(stores.chain.slots.value[1].bypassed, false);
      stores.chain.setSlotParam(stut.id, 0, 1);
      assertEqual(
        stores.chain.slots.value[1].bypassed,
        true,
        'switching Mode to UNLATCH disengages effect until held'
      );

      stores.chain.moveSlotToIndex(stut.id, 0);
      assertEqual(stores.chain.slots.value[0].id, stut.id);
      stores.chain.moveSlotDelta(stut.id, 2);
      assertEqual(stores.chain.slots.value[2].id, stut.id);
    } finally {
      stores.dispose();
    }
  });
});
