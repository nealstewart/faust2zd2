/**
 * High-Frequency 60 Hz Audio Telemetry Store (`createTelemetryStore`):
 * Isolates peak meters, oscilloscope/FFT frames, WebAudio context status, and NaN/clip health
 * from UI/mixer/editor stores so 60 fps updates touch ONLY their leaf DOM bindings.
 *
 * All mutations go through explicit action methods; signals are exposed read-only.
 */

import { clamp } from '../core/fp.js';
import { batch, computed, readonly, signal } from '../core/signals.js';

export function quantizeMeterPct(val) {
  return Math.min(100, Math.round(Math.pow(Math.min(val || 0, 1.2), 0.65) * 90));
}

export function quantizeMeterPeak(val) {
  return Math.round(clamp(0, 1.2, val || 0) * 200) / 200;
}

export const formatAudioStatusModel = (audioStatus) => {
  if (audioStatus.error) {
    return { text: audioStatus.error, cls: 'needs-attention' };
  }
  if (audioStatus.state === 'idle') {
    return { text: 'Audio: Tap to Start', cls: '' };
  }
  if (audioStatus.state === 'running') {
    const khz = ((audioStatus.sampleRate || 44100) / 1000).toFixed(1);
    return { text: `Audio: ${khz} kHz`, cls: 'running' };
  }
  return { text: `Audio: ${audioStatus.state} (tap to resume)`, cls: 'needs-attention' };
};

export function createTelemetryStore(initial = {}) {
  const scopeMode = signal(initial.scopeMode ?? 'scope'); // 'scope' | 'fft'
  const audioStatus = signal({
    state: 'idle',
    sampleRate: 44100,
    error: null,
    ...(initial.audioStatus || {}),
  });
  const meters = signal(initial.meters ?? [0, 0, 0, 0]);
  const rawPeaks = signal(initial.rawPeaks ?? [0, 0, 0, 0]);
  const healthNan = signal(initial.healthNan ?? 0);
  const healthClip = signal(initial.healthClip ?? 0);
  const scopeTick = signal(initial.scopeTick ?? 0);
  const timeData = signal(initial.timeData ?? null);
  const freqData = signal(initial.freqData ?? null);

  const isRunning = computed(() => audioStatus.value.state === 'running');
  const audioPill = computed(() => formatAudioStatusModel(audioStatus.value));
  const healthBadge = computed(() => {
    const nan = healthNan.value;
    const clip = healthClip.value;
    if (nan > 0) return { text: `NaN (${nan})`, cls: 'fail' };
    if (clip > 0) return { text: `CLIP (${clip})`, cls: 'warn' };
    return { text: 'OK', cls: 'ok' };
  });

  return {
    scopeMode: readonly(scopeMode),
    audioStatus: readonly(audioStatus),
    meters: readonly(meters),
    rawPeaks: readonly(rawPeaks),
    healthNan: readonly(healthNan),
    healthClip: readonly(healthClip),
    scopeTick: readonly(scopeTick),
    timeData: readonly(timeData),
    freqData: readonly(freqData),
    isRunning,
    audioPill,
    healthBadge,

    // ---- Action Methods ----
    toggleScopeMode() {
      scopeMode.value = scopeMode.peek() === 'scope' ? 'fft' : 'scope';
    },

    setScopeMode(mode) {
      if (mode === 'scope' || mode === 'fft') {
        scopeMode.value = mode;
      }
    },

    setAudioStatus(patch) {
      if (!patch || typeof patch !== 'object') return;
      const cur = audioStatus.peek();
      const next = { ...cur, ...patch };
      if (
        cur.state === next.state &&
        cur.sampleRate === next.sampleRate &&
        cur.error === next.error
      ) {
        return;
      }
      audioStatus.value = next;
    },

    resetHealth() {
      batch(() => {
        healthNan.value = 0;
        healthClip.value = 0;
      });
    },

    recordMeters(payload = {}) {
      const nextMeters = [
        quantizeMeterPct(payload.inL),
        quantizeMeterPct(payload.inR),
        quantizeMeterPct(payload.outL),
        quantizeMeterPct(payload.outR),
      ];
      const nextPeaks = [
        quantizeMeterPeak(payload.inL),
        quantizeMeterPeak(payload.inR),
        quantizeMeterPeak(payload.outL),
        quantizeMeterPeak(payload.outR),
      ];
      const addNan = payload.nanCount || 0;
      const addClip = payload.clipCount || 0;
      const curM = meters.peek();
      const curP = rawPeaks.peek();

      const metersChanged =
        curM[0] !== nextMeters[0] ||
        curM[1] !== nextMeters[1] ||
        curM[2] !== nextMeters[2] ||
        curM[3] !== nextMeters[3];
      const peaksChanged =
        curP[0] !== nextPeaks[0] ||
        curP[1] !== nextPeaks[1] ||
        curP[2] !== nextPeaks[2] ||
        curP[3] !== nextPeaks[3];

      if (!metersChanged && !peaksChanged && addNan === 0 && addClip === 0) {
        return;
      }

      batch(() => {
        if (metersChanged) meters.value = nextMeters;
        if (peaksChanged) rawPeaks.value = nextPeaks;
        if (addNan > 0) healthNan.value = healthNan.peek() + addNan;
        if (addClip > 0) healthClip.value = healthClip.peek() + addClip;
      });
    },

    recordScopeFrame(frame = {}) {
      batch(() => {
        timeData.value = frame.timeData ?? null;
        freqData.value = frame.freqData ?? null;
        scopeTick.value = scopeTick.peek() + 1;
      });
    },
  };
}
