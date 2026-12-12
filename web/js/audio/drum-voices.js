/**
 * Web Audio TR-808 & TR-909 Techno / Electro Drum Synthesizer Rack.
 * Reads live kit, decay, tone, level, swing, and pattern directly from `getState()`.
 */

import { computeSynthDrumBalanceGains } from '../stores/master-store.js';
import { DRUM_PAD_VOICES } from '../core/constants.js';
import { makeSoftClipCurve } from './synth-voices.js';

export function createDrumRack({ getCtx, getInputBus, getState, onPadFlash }) {
  let drumNoiseBuffer = null;
  let drumMasterGain = null;

  function ensureDrumMasterGain() {
    const ctx = getCtx();
    const inputBus = getInputBus();
    if (!ctx || !inputBus) return null;
    if (!drumMasterGain || drumMasterGain.context !== ctx) {
      drumMasterGain = ctx.createGain();
      drumMasterGain.connect(inputBus);
    }
    const s = getState();
    const { drumGain } = computeSynthDrumBalanceGains(s.master.synthDrumBalance);
    const lvl = (s.sources.drums.level / 100) * 1.15 * drumGain;
    drumMasterGain.gain.setTargetAtTime(lvl, ctx.currentTime, 0.015);
    return drumMasterGain;
  }

  function ensureDrumNoiseBuffer(ctx) {
    if (drumNoiseBuffer && drumNoiseBuffer.sampleRate === ctx.sampleRate) {
      return drumNoiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 1.0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    drumNoiseBuffer = buf;
    return buf;
  }

  function scheduleDrumVoice(voice, when, accent = false) {
    const ctx = getCtx();
    const drumBus = ensureDrumMasterGain();
    if (!ctx || !drumBus) return;

    const dr = getState().sources.drums;
    const is808 = dr.kit === '808';
    const decayNorm = dr.decay / 100;
    const toneNorm = dr.tone / 100;
    const vel = accent ? 1.0 : 0.72;

    if (voice === 'bd') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const gain = ctx.createGain();
      const startHz = is808 ? 148 : 185;
      const endHz = is808 ? 44 : 49;
      const sweepSec = is808 ? 0.032 : 0.038;
      const tailSec = is808 ? 0.24 + decayNorm * 0.62 : 0.14 + decayNorm * 0.24;

      osc.frequency.setValueAtTime(startHz, when);
      osc.frequency.exponentialRampToValueAtTime(endHz, when + sweepSec);
      osc.frequency.exponentialRampToValueAtTime(Math.max(32, endHz * 0.88), when + tailSec);

      const peak = (is808 ? 0.56 : 0.54) * vel;
      gain.gain.setValueAtTime(0.001, when);
      gain.gain.linearRampToValueAtTime(peak, when + 0.0025);
      gain.gain.exponentialRampToValueAtTime(0.0008, when + tailSec);

      if (!is808) {
        const shaper = ctx.createWaveShaper();
        shaper.curve = makeSoftClipCurve(1.9);
        osc.connect(shaper);
        shaper.connect(gain);

        const clickSrc = ctx.createBufferSource();
        clickSrc.buffer = ensureDrumNoiseBuffer(ctx);
        const clickHp = ctx.createBiquadFilter();
        clickHp.type = 'bandpass';
        clickHp.frequency.setValueAtTime(1600 + toneNorm * 2000, when);
        clickHp.Q.value = 1.4;
        const clickGain = ctx.createGain();
        clickGain.gain.setValueAtTime(0.24 * vel * (0.4 + 0.6 * toneNorm), when);
        clickGain.gain.exponentialRampToValueAtTime(0.001, when + 0.006);
        clickSrc.connect(clickHp);
        clickHp.connect(clickGain);
        clickGain.connect(drumBus);
        clickSrc.start(when);
        clickSrc.stop(when + 0.012);
      } else {
        osc.connect(gain);
      }

      gain.connect(drumBus);
      osc.start(when);
      osc.stop(when + tailSec + 0.03);
      return;
    }

    if (voice === 'sd') {
      const bodyDur = is808 ? 0.11 : 0.13;
      const freqs = is808 ? [185, 330] : [195, 345];
      freqs.forEach((f0, idx) => {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(f0 * 1.12, when);
        o.frequency.exponentialRampToValueAtTime(f0, when + 0.025);
        const g = ctx.createGain();
        g.gain.setValueAtTime((idx === 0 ? 0.24 : 0.14) * vel, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + bodyDur);
        o.connect(g);
        g.connect(drumBus);
        o.start(when);
        o.stop(when + bodyDur + 0.02);
      });

      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = ensureDrumNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime((is808 ? 1400 : 1100) + toneNorm * 1800, when);
      const ng = ctx.createGain();
      const snappyDur = (is808 ? 0.12 : 0.17) + decayNorm * 0.10;
      ng.gain.setValueAtTime((0.26 + 0.14 * toneNorm) * vel, when);
      ng.gain.exponentialRampToValueAtTime(0.001, when + snappyDur);
      noiseSrc.connect(hp);
      hp.connect(ng);
      ng.connect(drumBus);
      noiseSrc.start(when);
      noiseSrc.stop(when + snappyDur + 0.02);
      return;
    }

    if (voice === 'cp') {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = ensureDrumNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime((is808 ? 1050 : 1250) + toneNorm * 700, when);
      bp.Q.value = is808 ? 2.0 : 1.5;

      const g = ctx.createGain();
      const peak = 0.34 * vel;
      g.gain.setValueAtTime(0.001, when);
      [0.0, 0.010, 0.020].forEach((off) => {
        g.gain.setValueAtTime(peak, when + off);
        g.gain.exponentialRampToValueAtTime(peak * 0.22, when + off + 0.0085);
      });
      const tailDur = 0.11 + decayNorm * 0.14;
      g.gain.setValueAtTime(peak * 0.85, when + 0.030);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.030 + tailDur);

      noiseSrc.connect(bp);
      bp.connect(g);
      g.connect(drumBus);
      noiseSrc.start(when);
      noiseSrc.stop(when + 0.05 + tailDur);
      return;
    }

    if (voice === 'ch' || voice === 'oh') {
      const isOpen = voice === 'oh';
      const dur = isOpen ? 0.14 + decayNorm * 0.36 : 0.032 + decayNorm * 0.035;
      const ratios = is808
        ? [205.3, 304.4, 369.6, 522.7, 540.0, 800.0]
        : [232.0, 344.0, 417.0, 588.0, 610.0, 895.0];

      const sum = ctx.createGain();
      sum.gain.value = 0.22;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(7500 + toneNorm * 3500, when);
      bp.Q.value = 0.9;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(5200 + toneNorm * 2600, when);

      const env = ctx.createGain();
      const peak = (isOpen ? 0.24 : 0.21) * vel;
      env.gain.setValueAtTime(0.001, when);
      env.gain.linearRampToValueAtTime(peak, when + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0008, when + dur);

      sum.connect(bp);
      bp.connect(hp);
      hp.connect(env);
      env.connect(drumBus);

      ratios.forEach((f) => {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.setValueAtTime(f, when);
        o.connect(sum);
        o.start(when);
        o.stop(when + dur + 0.015);
      });
      return;
    }

    if (voice === 'cb') {
      const dur = is808 ? 0.11 + decayNorm * 0.12 : 0.045;
      const freqs = is808 ? [540, 800] : [460, 1680];
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(is808 ? 720 + toneNorm * 320 : 1200 + toneNorm * 900, when);
      bp.Q.value = is808 ? 2.4 : 3.2;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, when);
      env.gain.linearRampToValueAtTime((is808 ? 0.13 : 0.18) * vel, when + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0008, when + dur);

      bp.connect(env);
      env.connect(drumBus);

      freqs.forEach((f) => {
        const o = ctx.createOscillator();
        o.type = is808 ? 'square' : 'triangle';
        o.frequency.setValueAtTime(f, when);
        o.connect(bp);
        o.start(when);
        o.stop(when + dur + 0.015);
      });
    }
  }

  function advanceSequencer(stepState) {
    const ctx = getCtx();
    if (!ctx) return;
    const s = getState();
    const stepDur = 60.0 / s.tempo.bpm / 4.0;
    const swingFrac = (s.sources.drums.swing / 100) * 0.34;
    const grid = s.sources.drums.grid;

    while (stepState.nextTime < ctx.currentTime + 0.12) {
      const idx = stepState.step % 16;
      const swingOffset = idx % 2 === 1 ? stepDur * swingFrac : 0;
      const when = stepState.nextTime + swingOffset;

      for (const voice of DRUM_PAD_VOICES) {
        const hit = grid[voice]?.[idx] || 0;
        if (hit > 0) {
          scheduleDrumVoice(voice, when, hit === 2);
          if (onPadFlash) {
            const delayMs = Math.max(0, (when - ctx.currentTime) * 1000);
            setTimeout(() => onPadFlash(voice), delayMs);
          }
        }
      }
      stepState.nextTime += stepDur;
      stepState.step++;
    }
  }

  return {
    ensureDrumMasterGain,
    ensureDrumNoiseBuffer,
    scheduleDrumVoice,
    advanceSequencer,
  };
}
