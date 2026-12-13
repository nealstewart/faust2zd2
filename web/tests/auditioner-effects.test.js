/**
 * Unit tests for Shared Bench Reactive Audio Effects & Actions (`js/stores/bench-stores.js`)
 * and Auditioner Reactive AudioWorklet Delta Sync & Actions (`js/stores/auditioner-stores.js`).
 */

import {
  assert,
  assertDeepEqual,
  assertEqual,
  describe,
  it,
} from './test-harness.js';
import {
  bindAuditionerEffects,
  createAuditionerActions,
  createAuditionerStores,
} from '../js/stores/auditioner-stores.js';
import { MOCK_CATALOG } from './signals-and-auditioner.test.js';

describe('Auditioner reactive AudioWorklet delta effects & action methods', () => {
  it('bindAuditionerEffects posts only minimal AudioWorklet deltas on slot, param, bypass, BPM, and master changes', () => {
    const posted = [];
    const mockAudio = {
      isReady: () => true,
      postMaster: (m) => posted.push(['master', m.globalBypass, m.inputGainPct]),
      syncMixBuses: () => posted.push(['mixBuses']),
      setSampleLoop: (l) => posted.push(['loop', l]),
      addSlot: (sl, idx, bpm) => posted.push(['addSlot', sl.id, sl.slug, idx, bpm]),
      removeSlot: (id) => posted.push(['removeSlot', id]),
      reorderSlots: (order) => posted.push(['reorder', order]),
      postSlotBypass: (id, byp) => posted.push(['bypass', id, byp]),
      postSlotParam: (id, slot, coeff) => posted.push(['param', id, slot, Number(coeff.toFixed(2))]),
      postSlotBpm: (id, bpm) => posted.push(['bpm', id, bpm]),
      clearSlots: () => posted.push(['clear']),
    };

    const stores = createAuditionerStores();
    try {
      stores.hydrateCatalog(MOCK_CATALOG, []);
      bindAuditionerEffects(stores, mockAudio);

      // Unrelated UI tab or telemetry updates post zero AudioWorklet messages
      stores.sources.setActiveTab('drums');
      stores.telemetry.recordMeters({ inL: 0.4, inR: 0.4, outL: 0.4, outR: 0.4 });
      assertEqual(posted.length, 0);

      // Master bypass posts only master
      stores.master.toggleGlobalBypass();
      assertDeepEqual(posted, [['master', true, 100]]);

      // Param change on slot 0 posts only that single param slot
      posted.length = 0;
      const firstId = stores.chain.slots.value[0].id;
      stores.chain.setSlotParam(firstId, 0, 75);
      assertDeepEqual(posted, [['param', firstId, 5, 0.75]]);

      // Reorder posts only reorderSlots
      posted.length = 0;
      const secondId = stores.chain.slots.value[1].id;
      stores.chain.moveSlotDelta(firstId, 1);
      assertDeepEqual(posted, [['reorder', [secondId, firstId]]]);

      // BPM update posts BPM coeff to all active slots
      posted.length = 0;
      stores.tempo.setBpm(140);
      assertDeepEqual(posted, [
        ['bpm', secondId, 140],
        ['bpm', firstId, 140],
      ]);

      // Clear chain posts clearSlots
      posted.length = 0;
      stores.chain.clearChain();
      assertDeepEqual(posted, [['clear']]);
    } finally {
      stores.dispose();
    }
  });

  it('createAuditionerActions boots catalog, saves/deletes chains in storage, and pauses/resumes active sources', async () => {
    const calls = [];
    const memStorage = new Map();
    const storage = {
      getItem: (k) => memStorage.get(k) ?? null,
      setItem: (k, v) => memStorage.set(k, v),
    };

    const mockAudio = {
      ensureStarted: async () => { calls.push('ensureStarted'); },
      resetAllAudio: () => { calls.push('panic'); },
      startSynthSequencer: async () => { calls.push('startSynth'); },
      stopSynthSequencer: () => { calls.push('stopSynth'); },
      resetSynthPatternPhase: () => { calls.push('resetSynthPhase'); },
      startDrumSequencer: async () => { calls.push('startDrums'); },
      stopDrumSequencer: () => { calls.push('stopDrums'); },
      resetDrumPatternPhase: () => { calls.push('resetDrumPhase'); },
      playSample: async () => ({ duration: 2.0, currentTime: 0 }),
      pauseSample: () => 0.75,
    };

    const stores = createAuditionerStores();
    try {
      const actions = createAuditionerActions(
        { stores, audio: mockAudio },
        {
          fetchFn: async () => ({ ok: true, json: async () => MOCK_CATALOG }),
          storage,
          promptFn: () => 'My Custom Dub',
          confirmFn: () => true,
          alertFn: () => {},
          rng: () => 0.42,
          isMobileViewport: () => false,
        }
      );

      await actions.boot();
      assertEqual(stores.chain.slots.value.length, 2);
      assertEqual(stores.chain.chainBudget.value.slotCount, 2);
      assertEqual(stores.chain.activeChainIdentity.value.kind, 'preset');
      assertEqual(stores.chain.activeChainIdentity.value.dirty, false);

      // Editing a parameter marks the active chain dirty
      const firstSlot = stores.chain.slots.value[0];
      stores.chain.setSlotParam(firstSlot.id, 0, firstSlot.values[0] + 1);
      assertEqual(stores.chain.activeChainIdentity.value.dirty, true);

      // Save current chain & recall it after clearing
      actions.saveChain();
      assertEqual(stores.chain.activeSavedChainName.value, 'My Custom Dub');
      assertEqual(stores.chain.activeChainIdentity.value.kind, 'saved');
      assertEqual(stores.chain.activeChainIdentity.value.dirty, false);
      assertEqual(stores.chain.savedChains.value.length, 1);

      stores.chain.clearChain();
      assertEqual(stores.chain.slots.value.length, 0);
      stores.chain.loadSavedChain('My Custom Dub');
      assertEqual(stores.chain.slots.value.length, 2);

      // Delete saved chain
      actions.deleteActiveSavedChain();
      assertEqual(stores.chain.savedChains.value.length, 0);
      assertEqual(stores.chain.activeSavedChainName.value, null);

      // Master PLAY ALL -> PAUSE ALL -> RESUME ALL
      await actions.toggleMasterPause();
      assert(
        stores.sources.synth.playing.value && stores.sources.drums.playing.value,
        'PLAY ALL starts synth + drums'
      );

      await actions.toggleMasterPause();
      assert(
        !stores.sources.synth.playing.value && !stores.sources.drums.playing.value,
        'PAUSE ALL stops active sources'
      );
      assertDeepEqual(stores.sources.lastPausedSources.value, {
        synth: true,
        drums: true,
        sample: false,
      });

      await actions.toggleMasterPause();
      assert(
        stores.sources.synth.playing.value && stores.sources.drums.playing.value,
        'RESUME ALL restores paused sources'
      );
    } finally {
      stores.dispose();
    }
  });
});
