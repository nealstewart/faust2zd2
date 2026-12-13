/**
 * Pure mathematical & formatting helpers for Zoom ZD2 DSP parameters,
 * SVG rotary knob geometry, time-sync BPM labels, and momentary footswitch logic.
 */

import { clamp } from './fp.js';

export const ZD2_DSP_BUDGET = 270;

export const NOTE_LABELS = ['1/16', '1/8T', '1/8', '1/4T', '1/8.', '1/4', '1/4.'];
export const NOTE_BEATS = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1.0, 1.5];
export const NOTE_BEATS_BY_LABEL = Object.freeze({
  '1/32': 0.125,
  '1/16': 0.25,
  '1/8T': 1 / 3,
  '1/8': 0.5,
  '1/4T': 2 / 3,
  '1/8.': 0.75,
  '1/4': 1.0,
  '1/4.': 1.5,
});

export const BEAT_SYNC_SLUGS = new Set([
  'playdly',
  'firecho',
  'wtdelay',
  'pcm8dly',
  'pcm8csh',
  'cdskip',
]);

export function formatDspload(raw) {
  const v = Number(raw);
  if (!Number.isFinite(v) || v <= 0) return 'DSP ?';
  return `DSP ${((v / ZD2_DSP_BUDGET) * 100).toFixed(1)}% (${v} / ${ZD2_DSP_BUDGET})`;
}

export function formatDsploadShort(raw) {
  const v = Number(raw);
  if (!Number.isFinite(v) || v <= 0) return 'DSP ?';
  return `${((v / ZD2_DSP_BUDGET) * 100).toFixed(0)}% DSP`;
}

export function paramToCoeff(param, intVal) {
  if (param.curve === 'stock_vol') {
    return intVal <= 80 ? intVal / 80.0 : 1.0 + (intVal - 80.0) / 40.0;
  }
  const max = typeof param.max === 'number' && param.max > 0 ? param.max : 100;
  return max > 0 ? intVal / max : 0.0;
}

export function formatTime(sec) {
  const safe = !Number.isFinite(sec) || sec < 0 ? 0 : sec;
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function formatKnobValue(param, val, bpm = 120) {
  if (param.timeSync) {
    const minMs = param.timeSync.min_ms;
    const maxMs = param.timeSync.max_ms;
    const notes = param.timeSync.notes || NOTE_LABELS;
    const msMaxClick = maxMs - minMs;
    if (val > msMaxClick) {
      const noteIdx = clamp(0, notes.length - 1, val - msMaxClick - 1);
      const label = notes[noteIdx];
      const beats = NOTE_BEATS_BY_LABEL[label] ?? NOTE_BEATS[noteIdx] ?? 0.5;
      const ms = Math.min(maxMs, Math.round((60000 / bpm) * beats));
      return `${label} (${ms}ms)`;
    }
    return `${minMs + val} ms`;
  }
  return String(val);
}

export function knobValToNorm(param, val) {
  if (param.timeSync) {
    const minMs = Math.max(1, param.timeSync.min_ms);
    const maxMs = Math.max(minMs + 1, param.timeSync.max_ms);
    const msMax = param.timeSync.max_ms - param.timeSync.min_ms;
    const nNotes = Math.max(1, param.max - msMax);
    if (val <= msMax) {
      const ms = Math.max(minMs, param.timeSync.min_ms + val);
      const frac = Math.log(ms / minMs) / Math.log(maxMs / minMs);
      return clamp(0, 1, frac) * 0.72;
    }
    return 0.72 + ((val - msMax) / nNotes) * 0.28;
  }
  const min = param.min ?? 0;
  const max = param.max ?? 100;
  return max > min ? clamp(0, 1, (val - min) / (max - min)) : 0;
}

export function knobNormToVal(param, norm) {
  const n = clamp(0, 1, norm);
  if (param.timeSync) {
    const minMs = Math.max(1, param.timeSync.min_ms);
    const maxMs = Math.max(minMs + 1, param.timeSync.max_ms);
    const msMax = param.timeSync.max_ms - param.timeSync.min_ms;
    const nNotes = Math.max(1, param.max - msMax);
    if (n <= 0.72) {
      const frac = n / 0.72;
      const ms = minMs * Math.pow(maxMs / minMs, frac);
      return clamp(0, msMax, Math.round(ms - param.timeSync.min_ms));
    }
    const noteStep = clamp(1, nNotes, Math.ceil(((n - 0.72) / 0.28) * nNotes));
    return msMax + noteStep;
  }
  const min = param.min ?? 0;
  const max = param.max ?? 100;
  return clamp(min, max, Math.round(min + n * (max - min)));
}

export function knobWheelStep(param, curVal, deltaY) {
  const min = param.min ?? 0;
  const max = param.max ?? 100;
  let step = Math.max(1, Math.round((max - min) / 40));
  if (param.timeSync) {
    const msMax = param.timeSync.max_ms - param.timeSync.min_ms;
    if (curVal > msMax || (curVal === msMax && deltaY < 0)) {
      step = 1;
    } else {
      const curMs = param.timeSync.min_ms + curVal;
      step = Math.max(1, Math.round(curMs * 0.08));
    }
  }
  return clamp(min, max, curVal + (deltaY < 0 ? step : -step));
}

export function isSlotMomentary(effect, values) {
  if (!effect || !Array.isArray(effect.params)) return false;
  const toggleParam = effect.params.find((p) => p.footswitchToggle);
  if (!toggleParam) return false;
  const v = values ? values[toggleParam.index] : toggleParam.default;
  return v === 1; // 1 = UNLATCH
}

const KNOB_R = 22;
const KNOB_CX = 30;
const KNOB_CY = 30;
const KNOB_START_DEG = -225;
const KNOB_SWEEP_DEG = 270;

function polar(deg) {
  const rad = (deg * Math.PI) / 180;
  return [KNOB_CX + KNOB_R * Math.cos(rad), KNOB_CY + KNOB_R * Math.sin(rad)];
}

export function knobArcPath(a0, a1) {
  const [x0, y0] = polar(a0);
  const [x1, y1] = polar(a1);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${KNOB_R} ${KNOB_R} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export const KNOB_TRACK_PATH = knobArcPath(KNOB_START_DEG, KNOB_START_DEG + KNOB_SWEEP_DEG);

export function computeKnobSvgGeometry(norm) {
  const n = clamp(0, 1, norm);
  const deg = KNOB_START_DEG + n * KNOB_SWEEP_DEG;
  const rad = (deg * Math.PI) / 180;
  return {
    trackPath: KNOB_TRACK_PATH,
    arcPath: n <= 0.001 ? '' : knobArcPath(KNOB_START_DEG, deg),
    x1: (KNOB_CX + 4 * Math.cos(rad)).toFixed(2),
    y1: (KNOB_CY + 4 * Math.sin(rad)).toFixed(2),
    x2: (KNOB_CX + 13 * Math.cos(rad)).toFixed(2),
    y2: (KNOB_CY + 13 * Math.sin(rad)).toFixed(2),
  };
}
