/**
 * Shared Multi-Source Audition Stores (`createSynthStore`, `createDrumsStore`,
 * `createSampleStore`, `createMicStore`, `createSourcesStore`), reused identically
 * by both WebAssembly Auditioner and Studio IDE.
 */

import { clamp } from '../core/fp.js';
import { formatTime } from '../core/dsp-params.js';
import {
  ACID_PATTERNS,
  DREAMY_PAD_CHORDS,
  DRUM_PATTERNS,
  JANGLE_GUITAR_CHORDS,
  SYNTH_COMBO_OPTIONS,
  cloneDrumPattern,
  isGuitarPattern,
  isPadPattern,
} from '../core/constants.js';
import { batch, computed, readonly, signal } from '../core/signals.js';

const normalizeVoiceId = (v) => (v === 'guitar_strum' ? 'guitar' : v);

export function createSynthStore(initial = {}, { onStartedPlaying = null } = {}) {
  const playing = signal(Boolean(initial.playing ?? false));
  const voice = signal(normalizeVoiceId(initial.voice ?? 'saw_pad'));
  const pattern = signal(initial.pattern ?? 'detuned_saw_pad');
  const comboMenuOpen = signal(false);
  const cutoff = signal(clamp(0, 100, Number(initial.cutoff ?? 38)));
  const resonance = signal(clamp(0, 100, Number(initial.resonance ?? 72)));
  const fltEnv = signal(clamp(0, 100, Number(initial.fltEnv ?? 55)));
  const ampEnv = signal(clamp(0, 100, Number(initial.ampEnv ?? 55)));
  const extrasOpen = signal(Boolean(initial.extrasOpen ?? false));
  const acidSteps = signal(
    initial.acidSteps
      ? initial.acidSteps.map((s) => ({ ...s }))
      : ACID_PATTERNS.acid1.map((s) => ({ ...s }))
  );
  const padChords = signal(
    initial.padChords
      ? initial.padChords.map((c) => [...c])
      : DREAMY_PAD_CHORDS.map((c) => [...c])
  );
  const guitarChords = signal(
    initial.guitarChords
      ? initial.guitarChords.map((c) => [...c])
      : JANGLE_GUITAR_CHORDS.map((c) => [...c])
  );
  const pressedKeys = signal({ ...(initial.pressedKeys || {}) });

  const showAcidEnv = computed(() => true);

  const activeComboId = computed(() => {
    const v = voice.value;
    const p = pattern.value;
    const match = SYNTH_COMBO_OPTIONS.find((c) => c.voice === v && c.pattern === p);
    return match ? match.id : '__custom__';
  });

  const transportLabels = computed(() => {
    const pat = pattern.value;
    const isPad = isPadPattern(pat);
    const isGtr = isGuitarPattern(pat);
    const run = playing.value;
    return {
      mainText: run
        ? (isGtr ? '■ Stop Guitar' : isPad ? '■ Stop Pad' : '■ Stop 303')
        : (isGtr ? '▶ Guitar Loop' : isPad ? '▶ Pad Loop' : '▶ 303 Loop'),
      pillText: run
        ? (isGtr ? '■ Gtr' : isPad ? '■ Pad' : '■ 303')
        : (isGtr ? '▶ Gtr' : isPad ? '▶ Pad' : '▶ 303'),
      running: run,
    };
  });

  return {
    playing: readonly(playing),
    voice: readonly(voice),
    pattern: readonly(pattern),
    comboMenuOpen: readonly(comboMenuOpen),
    activeComboId,
    cutoff: readonly(cutoff),
    resonance: readonly(resonance),
    fltEnv: readonly(fltEnv),
    ampEnv: readonly(ampEnv),
    extrasOpen: readonly(extrasOpen),
    acidSteps: readonly(acidSteps),
    padChords: readonly(padChords),
    guitarChords: readonly(guitarChords),
    pressedKeys: readonly(pressedKeys),
    showAcidEnv,
    transportLabels,

    // Non-tracking snapshot for WebAudio voice scheduling
    peekSnapshot() {
      return {
        playing: playing.peek(),
        voice: voice.peek(),
        pattern: pattern.peek(),
        cutoff: cutoff.peek(),
        resonance: resonance.peek(),
        fltEnv: fltEnv.peek(),
        ampEnv: ampEnv.peek(),
        acidSteps: acidSteps.peek(),
        padChords: padChords.peek(),
        guitarChords: guitarChords.peek(),
      };
    },

    // ---- Action Methods ----
    setPlaying(nextPlaying) {
      const bool = Boolean(nextPlaying);
      const was = playing.peek();
      if (was === bool) return;
      batch(() => {
        playing.value = bool;
        if (!was && bool && onStartedPlaying) onStartedPlaying();
      });
    },

    setParam(patch) {
      if (!patch || typeof patch !== 'object') return;
      batch(() => {
        if (typeof patch.voice === 'string') {
          voice.value = normalizeVoiceId(patch.voice);
          comboMenuOpen.value = false;
        }
        if (patch.cutoff !== undefined) cutoff.value = clamp(0, 100, Math.round(Number(patch.cutoff)));
        if (patch.resonance !== undefined) resonance.value = clamp(0, 100, Math.round(Number(patch.resonance)));
        if (patch.fltEnv !== undefined) fltEnv.value = clamp(0, 100, Math.round(Number(patch.fltEnv)));
        if (patch.ampEnv !== undefined) ampEnv.value = clamp(0, 100, Math.round(Number(patch.ampEnv)));
      });
    },

    toggleExtras() {
      extrasOpen.value = !extrasOpen.peek();
    },

    setComboMenuOpen(open) {
      comboMenuOpen.value = Boolean(open);
    },

    toggleComboMenuOpen() {
      comboMenuOpen.value = !comboMenuOpen.peek();
    },

    selectCombo(comboId) {
      const combo = SYNTH_COMBO_OPTIONS.find((c) => c.id === comboId);
      if (!combo) return;
      batch(() => {
        if (isGuitarPattern(combo.pattern)) {
          guitarChords.value = JANGLE_GUITAR_CHORDS.map((c) => [...c]);
        } else if (isPadPattern(combo.pattern)) {
          padChords.value = DREAMY_PAD_CHORDS.map((c) => [...c]);
        } else if (ACID_PATTERNS[combo.pattern]) {
          acidSteps.value = ACID_PATTERNS[combo.pattern].map((s) => ({ ...s }));
        }
        voice.value = normalizeVoiceId(combo.voice);
        pattern.value = combo.pattern;
        comboMenuOpen.value = false;
      });
    },

    selectPattern(patternId) {
      const val = String(patternId || '');
      if (!val) return;
      batch(() => {
        if (isGuitarPattern(val)) {
          guitarChords.value = JANGLE_GUITAR_CHORDS.map((c) => [...c]);
        } else if (isPadPattern(val)) {
          padChords.value = DREAMY_PAD_CHORDS.map((c) => [...c]);
        } else if (ACID_PATTERNS[val]) {
          acidSteps.value = ACID_PATTERNS[val].map((s) => ({ ...s }));
        }
        pattern.value = val;
        comboMenuOpen.value = false;
      });
    },

    randomize(rng = Math.random) {
      const pat = pattern.peek();
      if (isGuitarPattern(pat)) {
        const pool = [
          [40, 47, 52, 56, 59, 64],
          [45, 52, 57, 59, 64, 68],
          [49, 56, 59, 61, 64, 68],
          [47, 54, 59, 61, 64, 66],
          [42, 49, 54, 57, 61, 64],
          [44, 51, 56, 59, 63, 64],
          [45, 52, 57, 60, 64, 67],
          [40, 47, 52, 54, 59, 64],
        ];
        guitarChords.value = Array.from({ length: 4 }, (_, i) => {
          const ch = i === 0 ? pool[0] : pool[Math.floor(rng() * pool.length)];
          return [...ch];
        });
        return;
      }

      if (isPadPattern(pat)) {
        const pool = [
          [48, 55, 58, 62],
          [44, 51, 55, 60],
          [41, 48, 51, 55],
          [46, 53, 55, 62],
          [43, 50, 53, 58],
          [44, 51, 56, 62],
          [39, 46, 50, 55],
          [41, 48, 53, 58],
          [48, 55, 60, 65],
          [43, 50, 53, 60],
        ];
        padChords.value = Array.from({ length: 8 }, (_, i) => {
          const ch = i === 0 ? pool[0] : pool[Math.floor(rng() * pool.length)];
          return [...ch];
        });
        return;
      }

      const scale = [36, 36, 36, 37, 39, 41, 43, 46, 48, 48, 51];
      acidSteps.value = Array.from({ length: 16 }, (_, i) => {
        const rest = i !== 0 && rng() < 0.22;
        const n = rest ? null : i === 0 ? 36 : scale[Math.floor(rng() * scale.length)];
        return {
          n,
          a: !rest && (i % 4 === 0 || rng() < 0.35) ? 1 : 0,
          s: !rest && i > 0 && rng() < 0.28 ? 1 : 0,
        };
      });
    },

    setKeyPressed(key, isPressed) {
      const curMap = pressedKeys.peek();
      const cur = Boolean(curMap[key]);
      const next = Boolean(isPressed);
      if (cur === next) return;
      const copy = { ...curMap };
      if (next) copy[key] = true;
      else delete copy[key];
      pressedKeys.value = copy;
    },
  };
}

export function createDrumsStore(initial = {}, { onStartedPlaying = null } = {}) {
  const playing = signal(Boolean(initial.playing ?? false));
  const kit = signal(initial.kit ?? '909');
  const pattern = signal(initial.pattern ?? 'detroit');
  const swing = signal(clamp(0, 100, Number(initial.swing ?? 14)));
  const decay = signal(clamp(0, 100, Number(initial.decay ?? 50)));
  const tone = signal(clamp(0, 100, Number(initial.tone ?? 60)));
  const level = signal(clamp(0, 100, Number(initial.level ?? 80)));
  const grid = signal(
    initial.grid ? cloneDrumPattern(initial.grid) : cloneDrumPattern(DRUM_PATTERNS.detroit)
  );
  const hitVoices = signal({ ...(initial.hitVoices || {}) });

  const transportLabels = computed(() => {
    const k = kit.value || '909';
    const run = playing.value;
    return {
      mainText: run ? `■ Stop ${k}` : `▶ ${k} Beat`,
      pillText: run ? `■ ${k}` : `▶ ${k}`,
      running: run,
    };
  });

  function setPadHit(voiceName, hit) {
    const curMap = hitVoices.peek();
    const cur = Boolean(curMap[voiceName]);
    const next = Boolean(hit);
    if (cur === next) return;
    const copy = { ...curMap };
    if (next) copy[voiceName] = true;
    else delete copy[voiceName];
    hitVoices.value = copy;
  }

  return {
    playing: readonly(playing),
    kit: readonly(kit),
    pattern: readonly(pattern),
    swing: readonly(swing),
    decay: readonly(decay),
    tone: readonly(tone),
    level: readonly(level),
    grid: readonly(grid),
    hitVoices: readonly(hitVoices),
    transportLabels,

    peekSnapshot() {
      return {
        playing: playing.peek(),
        kit: kit.peek(),
        pattern: pattern.peek(),
        swing: swing.peek(),
        decay: decay.peek(),
        tone: tone.peek(),
        level: level.peek(),
        grid: grid.peek(),
      };
    },

    // ---- Action Methods ----
    setPlaying(nextPlaying) {
      const bool = Boolean(nextPlaying);
      const was = playing.peek();
      if (was === bool) return;
      batch(() => {
        playing.value = bool;
        if (!was && bool && onStartedPlaying) onStartedPlaying();
      });
    },

    setParam(patch) {
      if (!patch || typeof patch !== 'object') return;
      batch(() => {
        if (patch.swing !== undefined) swing.value = clamp(0, 100, Math.round(Number(patch.swing)));
        if (patch.decay !== undefined) decay.value = clamp(0, 100, Math.round(Number(patch.decay)));
        if (patch.tone !== undefined) tone.value = clamp(0, 100, Math.round(Number(patch.tone)));
        if (patch.level !== undefined) level.value = clamp(0, 100, Math.round(Number(patch.level)));
      });
    },

    selectKit(nextKit) {
      const k = String(nextKit || '909');
      batch(() => {
        let nextPat = pattern.peek();
        let nextGrid = grid.peek();
        if (k === '808' && nextPat === 'techno909') {
          nextPat = 'electro808';
          nextGrid = cloneDrumPattern(DRUM_PATTERNS.electro808);
        } else if (k === '909' && nextPat === 'electro808') {
          nextPat = 'techno909';
          nextGrid = cloneDrumPattern(DRUM_PATTERNS.techno909);
        }
        kit.value = k;
        pattern.value = nextPat;
        grid.value = nextGrid;
      });
    },

    selectPattern(nextPattern) {
      const pat = String(nextPattern || '');
      if (!pat) return;
      batch(() => {
        if (DRUM_PATTERNS[pat]) {
          grid.value = cloneDrumPattern(DRUM_PATTERNS[pat]);
        }
        if (pat === 'electro808') kit.value = '808';
        else if (pat === 'techno909') kit.value = '909';
        pattern.value = pat;
      });
    },

    setGrid(nextGrid) {
      grid.value = nextGrid;
    },

    randomize(rng = Math.random) {
      const is808 = kit.peek() === '808';
      const steps = Array.from({ length: 16 }, (_, i) => i);
      grid.value = {
        bd: steps.map((i) => {
          if (is808) {
            if (i === 0) return 2;
            if (i === 6 || i === 10) return rng() < 0.78 ? 2 : 0;
            return rng() < 0.14 ? 1 : 0;
          }
          if (i % 4 === 0) return 2;
          return i === 15 && rng() < 0.5 ? 1 : rng() < 0.1 ? 1 : 0;
        }),
        sd: steps.map((i) => (i === 4 || i === 12 ? 2 : rng() < 0.14 ? 1 : 0)),
        cp: steps.map((i) => (i === 4 || i === 12 ? (rng() < 0.85 ? 2 : 0) : rng() < 0.08 ? 1 : 0)),
        ch: steps.map((i) =>
          i % 2 === 0 ? (rng() < 0.75 ? 1 : 0) : rng() < 0.65 ? (rng() < 0.35 ? 2 : 1) : 0
        ),
        oh: steps.map((i) => (i % 4 === 2 && rng() < 0.7 ? 2 : 0)),
        cb: steps.map((i) => (rng() < (is808 ? 0.08 : 0.1) ? (rng() < 0.35 ? 2 : 1) : 0)),
      };
    },

    setPadHit,

    flashPad(voiceName, durationMs = 85) {
      setPadHit(voiceName, true);
      setTimeout(() => setPadHit(voiceName, false), durationMs);
    },
  };
}

export function createSampleStore(initial = {}, { onStartedPlaying = null } = {}) {
  const selectedUrl = signal(initial.selectedUrl ?? '');
  const customFileName = signal(initial.customFileName ?? null);
  const playing = signal(Boolean(initial.playing ?? false));
  const loop = signal(Boolean(initial.loop ?? true));
  const currentTime = signal(Number(initial.currentTime ?? 0));
  const duration = signal(Number(initial.duration ?? 0));
  const statusText = signal(initial.statusText ?? '');

  const scrubModel = computed(() => {
    const dur = duration.value || 0;
    const pos = currentTime.value || 0;
    return {
      timeText: dur > 0 ? `${formatTime(pos)} / ${formatTime(dur)}` : '0:00 / 0:00',
      scrubVal: dur > 0 ? Math.round((pos / dur) * 1000) : 0,
    };
  });

  return {
    selectedUrl: readonly(selectedUrl),
    customFileName: readonly(customFileName),
    playing: readonly(playing),
    loop: readonly(loop),
    currentTime: readonly(currentTime),
    duration: readonly(duration),
    statusText: readonly(statusText),
    scrubModel,

    // ---- Action Methods ----
    hydrateDefaultUrl(samples) {
      const defaultUrl = samples?.[0]?.url || '';
      if (defaultUrl && !selectedUrl.peek()) {
        selectedUrl.value = defaultUrl;
      }
    },

    setState(patch) {
      if (!patch || typeof patch !== 'object') return;
      const wasPlaying = playing.peek();
      batch(() => {
        if (patch.selectedUrl !== undefined) selectedUrl.value = String(patch.selectedUrl);
        if (patch.customFileName !== undefined) customFileName.value = patch.customFileName;
        if (patch.playing !== undefined) playing.value = Boolean(patch.playing);
        if (patch.loop !== undefined) loop.value = Boolean(patch.loop);
        if (patch.currentTime !== undefined) currentTime.value = Number(patch.currentTime) || 0;
        if (patch.duration !== undefined) duration.value = Number(patch.duration) || 0;
        if (patch.statusText !== undefined) statusText.value = String(patch.statusText);
        if (!wasPlaying && playing.peek() && onStartedPlaying) onStartedPlaying();
      });
    },

    toggleLoop() {
      loop.value = !loop.peek();
    },

    setPlayhead(seconds) {
      const sec = Number(seconds) || 0;
      if (Math.abs(currentTime.peek() - sec) < 0.05) return;
      currentTime.value = sec;
    },
  };
}

export function createMicStore(initial = {}) {
  const active = signal(Boolean(initial.active ?? false));
  const statusText = signal(initial.statusText ?? 'Idle (use headphones to avoid feedback)');
  const selectedDeviceId = signal(initial.selectedDeviceId ?? '');
  const devices = signal(Array.isArray(initial.devices) ? [...initial.devices] : []);

  return {
    active: readonly(active),
    statusText: readonly(statusText),
    selectedDeviceId: readonly(selectedDeviceId),
    devices: readonly(devices),

    // ---- Action Methods ----
    setState(patch) {
      if (!patch || typeof patch !== 'object') return;
      batch(() => {
        if (patch.active !== undefined) active.value = Boolean(patch.active);
        if (patch.statusText !== undefined) statusText.value = String(patch.statusText);
        if (patch.selectedDeviceId !== undefined) selectedDeviceId.value = String(patch.selectedDeviceId);
        if (Array.isArray(patch.devices)) devices.value = patch.devices;
      });
    },

    selectDevice(deviceId) {
      selectedDeviceId.value = String(deviceId ?? '');
    },
  };
}

export function createSourcesStore(initial = {}) {
  const activeTab = signal(initial.activeSourceTab ?? 'synth');
  const lastPausedSources = signal(initial.lastPausedSources ?? null);

  const clearPausedOnStart = () => {
    if (lastPausedSources.peek() !== null) {
      lastPausedSources.value = null;
    }
  };

  const synth = createSynthStore(initial.synth, { onStartedPlaying: clearPausedOnStart });
  const drums = createDrumsStore(initial.drums, { onStartedPlaying: clearPausedOnStart });
  const sample = createSampleStore(initial.sample, { onStartedPlaying: clearPausedOnStart });
  const mic = createMicStore(initial.mic);

  const isAnyPlaying = computed(() =>
    Boolean(synth.playing.value || drums.playing.value || sample.playing.value)
  );

  const masterPauseModel = computed(() => {
    if (isAnyPlaying.value) {
      return { text: '⏸ Pause', cls: 'is-playing' };
    }
    if (lastPausedSources.value) {
      return { text: '▶ Resume', cls: 'is-paused' };
    }
    return { text: '▶ Play', cls: '' };
  });

  return {
    activeTab: readonly(activeTab),
    lastPausedSources: readonly(lastPausedSources),
    synth,
    drums,
    sample,
    mic,
    isAnyPlaying,
    masterPauseModel,

    // ---- Action Methods ----
    setActiveTab(tabId) {
      activeTab.value = String(tabId || 'synth');
    },

    setLastPausedSources(snapshot) {
      lastPausedSources.value = snapshot;
    },
  };
}
