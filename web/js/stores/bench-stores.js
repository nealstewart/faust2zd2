/**
 * Shared Bench Store Graph, Reactive Audio Effects & Action Controller (`createBenchStores`,
 * `bindBenchAudioEffects`, `createBenchActions`):
 *
 * Composes `telemetryStore`, `masterStore`, `tempoStore`, and `sourcesStore` and wires
 * fine-grained signal `effect()`s to `createAudioDriver`. Shared identically by both
 * WebAssembly Pedalboard Auditioner and Studio IDE.
 */

import { effect } from '../core/signals.js';
import { createTelemetryStore } from './telemetry-store.js';
import { createMasterStore } from './master-store.js';
import { createTempoStore } from './tempo-store.js';
import { createSourcesStore } from './sources-store.js';

export function createBenchStores(initial = {}) {
  const telemetry = createTelemetryStore(initial.telemetry);
  const master = createMasterStore(initial.master);
  const tempo = createTempoStore(initial.tempo);
  const sources = createSourcesStore(initial.sources);

  function peekAudioSnapshot() {
    return {
      master: {
        ...master.workletMasterSnapshot.peek(),
        synthDrumBalance: master.synthDrumBalance.peek(),
        scopeMode: telemetry.scopeMode.peek(),
      },
      tempo: {
        bpm: tempo.bpm.peek(),
      },
      sources: {
        activeTab: sources.activeTab.peek(),
        synth: sources.synth.peekSnapshot(),
        drums: sources.drums.peekSnapshot(),
        sample: {
          selectedUrl: sources.sample.selectedUrl.peek(),
          playing: sources.sample.playing.peek(),
          loop: sources.sample.loop.peek(),
        },
      },
    };
  }

  return {
    telemetry,
    master,
    tempo,
    sources,
    peekAudioSnapshot,
  };
}

/**
 * Registers fine-grained signal `effect()`s inside the caller's `effectScope`
 * so master gain/mix/bypass, synth/drum bus balance, and sample loop sync
 * automatically whenever their specific signals mutate after audio is ready.
 */
export function bindBenchAudioEffects(bench, audio) {
  const { master, sources } = bench;

  let firstMaster = true;
  const disposeMaster = effect(() => {
    const snap = master.workletMasterSnapshot.value;
    if (firstMaster) {
      firstMaster = false;
      return;
    }
    if (audio.isReady()) {
      audio.postMaster(snap);
    }
  });

  let firstMixBus = true;
  const disposeMixBus = effect(() => {
    // Subscribe solely to synth/drum balance and drum level
    void master.synthDrumBalance.value;
    void sources.drums.level.value;
    if (firstMixBus) {
      firstMixBus = false;
      return;
    }
    if (audio.isReady()) {
      audio.syncMixBuses();
    }
  });

  let firstLoop = true;
  const disposeLoop = effect(() => {
    const loop = sources.sample.loop.value;
    if (firstLoop) {
      firstLoop = false;
      return;
    }
    if (audio.isReady()) {
      audio.setSampleLoop(loop);
    }
  });

  let firstSynthFilter = true;
  const disposeSynthFilter = effect(() => {
    void sources.synth.cutoff.value;
    void sources.synth.resonance.value;
    if (firstSynthFilter) {
      firstSynthFilter = false;
      return;
    }
    if (audio.isReady() && typeof audio.syncSynthFilter === 'function') {
      audio.syncSynthFilter();
    }
  });

  return () => {
    disposeMaster();
    disposeMixBus();
    disposeLoop();
    disposeSynthFilter();
  };
}

/**
 * Explicit async/audio bench action methods shared across Auditioner and Studio IDE.
 */
export function createBenchActions({ bench, audio }, deps = {}) {
  const { rng = Math.random } = deps;
  const { telemetry, sources } = bench;
  const { synth, drums, sample, mic } = sources;

  async function startSynth() {
    await audio.startSynthSequencer();
    synth.setPlaying(true);
  }

  function stopSynth() {
    audio.stopSynthSequencer();
    synth.setPlaying(false);
  }

  async function startDrums() {
    await audio.startDrumSequencer();
    drums.setPlaying(true);
  }

  function stopDrums() {
    audio.stopDrumSequencer();
    drums.setPlaying(false);
  }

  async function playSampleFlow() {
    const info = await audio.playSample();
    if (info) {
      sample.setState({
        playing: true,
        duration: info.duration,
        currentTime: info.currentTime,
        statusText: `Playing (${info.duration.toFixed(1)} s)`,
      });
    }
  }

  function pauseSampleFlow() {
    const pos = audio.pauseSample();
    sample.setState({ playing: false, currentTime: pos });
  }

  return {
    ensureAudio() {
      return audio.ensureStarted().catch(() => {});
    },

    panic() {
      audio.resetAllAudio();
      telemetry.resetHealth();
    },

    toggleMasterPause() {
      if (sources.isAnyPlaying.peek()) {
        const paused = {
          synth: synth.playing.peek(),
          drums: drums.playing.peek(),
          sample: sample.playing.peek(),
        };
        if (paused.synth) stopSynth();
        if (paused.drums) stopDrums();
        if (paused.sample) pauseSampleFlow();
        sources.setLastPausedSources(paused);
        return Promise.resolve();
      }

      const toStart = sources.lastPausedSources.peek() || (
        sources.activeTab.peek() === 'sample'
          ? { synth: false, drums: false, sample: true }
          : { synth: true, drums: true, sample: false }
      );
      sources.setLastPausedSources(null);

      return (async () => {
        if (toStart.drums && !drums.playing.peek()) await startDrums();
        if (toStart.synth && !synth.playing.peek()) await startSynth();
        if (toStart.sample && !sample.playing.peek()) await playSampleFlow();
      })();
    },

    toggleSynth() {
      if (synth.playing.peek()) {
        stopSynth();
        return Promise.resolve();
      }
      return startSynth();
    },

    changeSynthCombo(comboId) {
      synth.selectCombo(comboId);
      audio.resetSynthPatternPhase();
    },

    changeSynthPattern(patternId) {
      synth.selectPattern(patternId);
      audio.resetSynthPatternPhase();
    },

    randomizeSynth() {
      synth.randomize(rng);
    },

    triggerSynthNote(freq) {
      return audio.triggerSynthNote(freq);
    },

    toggleDrums() {
      if (drums.playing.peek()) {
        stopDrums();
        return Promise.resolve();
      }
      return startDrums();
    },

    changeDrumPattern(patternId) {
      drums.selectPattern(patternId);
      audio.resetDrumPatternPhase();
    },

    randomizeDrums() {
      drums.randomize(rng);
    },

    triggerDrumPad(voice) {
      return audio.triggerDrumPad(voice);
    },

    selectSample(url) {
      const wasPlaying = sample.playing.peek();
      if (wasPlaying) pauseSampleFlow();
      sample.setState({ selectedUrl: url, currentTime: 0, statusText: '' });
      if (!url || url === '__custom__') return Promise.resolve();
      return (async () => {
        const duration = await audio.loadSampleUrl(url);
        sample.setState({ duration, currentTime: 0 });
        if (wasPlaying) await playSampleFlow();
      })();
    },

    toggleSample() {
      if (sample.playing.peek()) {
        pauseSampleFlow();
        return Promise.resolve();
      }
      return playSampleFlow();
    },

    async scrubSample(frac) {
      const pos = await audio.scrubSample(frac);
      if (pos !== null) {
        sample.setState({ currentTime: pos });
      }
    },

    async loadLocalAudio(file) {
      if (!file) return;
      if (sample.playing.peek()) pauseSampleFlow();
      if (synth.playing.peek()) stopSynth();
      if (drums.playing.peek()) stopDrums();
      try {
        const duration = await audio.decodeLocalFile(file);
        sample.setState({
          customFileName: file.name,
          selectedUrl: '__custom__',
          duration,
          currentTime: 0,
          statusText: `Loaded ${file.name} (${duration.toFixed(1)} s)`,
        });
        sources.setActiveTab('sample');
        await playSampleFlow();
      } catch (err) {
        sample.setState({
          playing: false,
          statusText: `Decode error: ${err?.message || err}`,
        });
      }
    },

    async toggleMic() {
      if (mic.active.peek()) {
        audio.stopMic();
        mic.setState({ active: false, statusText: 'Stopped' });
        return;
      }
      try {
        const devices = await audio.startMic(mic.selectedDeviceId.peek() || undefined);
        const selectedDeviceId = mic.selectedDeviceId.peek() || devices[0]?.deviceId || '';
        mic.setState({
          active: true,
          statusText: 'Live Input Active',
          devices,
          selectedDeviceId,
        });
      } catch (err) {
        mic.setState({
          active: false,
          statusText: `Mic error: ${err?.message || err}`,
        });
      }
    },

    triggerTestSignal(kind) {
      return audio.triggerTestSignal(kind);
    },
  };
}
