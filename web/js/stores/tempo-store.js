/**
 * Shared Global Tempo & Rolling Tap-Tempo Store (`createTempoStore`),
 * reused by both WebAssembly Auditioner and Studio IDE.
 */

import { clamp } from '../core/fp.js';
import { batch, readonly, signal } from '../core/signals.js';

export function createTempoStore(initial = {}) {
  const bpm = signal(clamp(60, 200, Math.round(Number(initial.bpm ?? 120))));
  const tapTimes = signal(Array.isArray(initial.tapTimes) ? [...initial.tapTimes] : []);

  return {
    bpm: readonly(bpm),
    tapTimes: readonly(tapTimes),

    // ---- Action Methods ----
    setBpm(nextBpm) {
      bpm.value = clamp(60, 200, Math.round(Number(nextBpm) || 120));
    },

    tapTempo(nowMs) {
      const now = Number(nowMs);
      if (!Number.isFinite(now)) return;
      let prevTaps = tapTimes.peek();
      if (prevTaps.length > 0 && now - prevTaps[prevTaps.length - 1] > 2000) {
        prevTaps = [];
      }
      const nextTaps = [...prevTaps, now].slice(-5);
      let nextBpm = bpm.peek();
      if (nextTaps.length >= 2) {
        let sum = 0;
        for (let i = 1; i < nextTaps.length; i++) {
          sum += nextTaps[i] - nextTaps[i - 1];
        }
        const avgMs = sum / (nextTaps.length - 1);
        if (avgMs > 150) {
          nextBpm = clamp(60, 200, Math.round(60000 / avgMs));
        }
      }
      batch(() => {
        tapTimes.value = nextTaps;
        bpm.value = nextBpm;
      });
    },
  };
}
