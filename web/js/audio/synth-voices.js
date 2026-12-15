/**
 * Web Audio Multi-Voice Synthesizer Rack for the Pedalboard Auditioner:
 *  - TB-303 Acid Saw & Square (cascaded 24dB/oct lowpass + diode waveshaper)
 *  - Roland SH-101 Rubbery Bass (CEM3340 saw + -1 oct square sub)
 *  - Karplus-Strong Single-Coil Jangle Guitar
 *  - Detuned Saw Pad, 4-Stage Dreamy Pad, Pluck, and Whole-Note A2 Saw
 *
 * Reads live parameters directly from `getState()` — zero DOM queries, zero shadow state.
 */

import { computeSynthDrumBalanceGains } from '../stores/master-store.js';
import { isGuitarPattern, isPadPattern } from '../core/constants.js';

export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

export function makeSoftClipCurve(amount = 2.2) {
  const n = 256;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

function holdParamAt(param, when) {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(when);
  } else {
    param.cancelScheduledValues(when);
  }
}

export function createSynthRack({ getCtx, getInputBus, getState }) {
  let acidVoice = null;
  let sh101Voice = null;
  let synthMasterGain = null;
  const activePadEnvs = new Set();

  function ensureSynthMasterGain() {
    const ctx = getCtx();
    const inputBus = getInputBus();
    if (!ctx || !inputBus) return null;
    if (!synthMasterGain || synthMasterGain.context !== ctx) {
      synthMasterGain = ctx.createGain();
      synthMasterGain.connect(inputBus);
    }
    const { synthGain } = computeSynthDrumBalanceGains(getState().master.synthDrumBalance);
    synthMasterGain.gain.setTargetAtTime(synthGain * 0.42, ctx.currentTime, 0.015);
    return synthMasterGain;
  }

  function ensureAcidVoice() {
    const ctx = getCtx();
    if (acidVoice && acidVoice.osc.context === ctx) return acidVoice;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 65.41;

    const f1 = ctx.createBiquadFilter();
    f1.type = 'lowpass';
    f1.frequency.value = 320;
    f1.Q.value = 8.0;

    const f2 = ctx.createBiquadFilter();
    f2.type = 'lowpass';
    f2.frequency.value = 320;
    f2.Q.value = 4.5;

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeSoftClipCurve(2.4);
    shaper.oversample = '2x';

    const vca = ctx.createGain();
    vca.gain.value = 0.0;

    osc.connect(f1);
    f1.connect(f2);
    f2.connect(shaper);
    shaper.connect(vca);
    vca.connect(ensureSynthMasterGain());
    osc.start();

    acidVoice = { osc, f1, f2, shaper, vca, lastFreq: 65.41 };
    return acidVoice;
  }

  function ensureSh101Voice() {
    const ctx = getCtx();
    if (sh101Voice && sh101Voice.oscSaw.context === ctx) return sh101Voice;

    const oscSaw = ctx.createOscillator();
    oscSaw.type = 'sawtooth';
    oscSaw.frequency.value = 49.0;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'square';
    oscSub.frequency.value = 24.5;

    const sawGain = ctx.createGain();
    sawGain.gain.value = 0.58;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.52;

    const f1 = ctx.createBiquadFilter();
    f1.type = 'lowpass';
    f1.frequency.value = 260;
    f1.Q.value = 1.6;

    const f2 = ctx.createBiquadFilter();
    f2.type = 'lowpass';
    f2.frequency.value = 260;
    f2.Q.value = 0.707;

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeSoftClipCurve(1.05);
    shaper.oversample = '2x';

    const vca = ctx.createGain();
    vca.gain.value = 0.0;

    oscSaw.connect(sawGain);
    oscSub.connect(subGain);
    sawGain.connect(f1);
    subGain.connect(f1);
    f1.connect(f2);
    f2.connect(shaper);
    shaper.connect(vca);
    vca.connect(ensureSynthMasterGain());

    oscSaw.start();
    oscSub.start();

    sh101Voice = { oscSaw, oscSub, subGain, f1, f2, shaper, vca, lastFreq: 49.0 };
    return sh101Voice;
  }

  function scheduleSh101Step(freq, when, stepDur, accent, slide) {
    const v = ensureSh101Voice();
    const sy = getState().sources.synth;
    const cutNorm = sy.cutoff / 100;
    const resNorm = sy.resonance / 100;
    const patVal = sy.pattern;
    const useEnv = patVal === 'acid1' || patVal === 'acid2' || patVal === 'sh101';
    const fltEnvNorm = useEnv ? sy.fltEnv / 100 : 0.55;
    const ampEnvNorm = useEnv ? sy.ampEnv / 100 : 0.55;

    const baseCut = 110 * Math.pow(9, cutNorm);
    const envHz = (70 + fltEnvNorm * 480) * (accent ? 1.35 : 1.0);
    const peakCut = Math.min(1800, baseCut + envHz);
    const q1 = 0.7 + resNorm * 2.2 + (accent ? 0.45 : 0.0);
    const fltTau = (0.035 + fltEnvNorm * fltEnvNorm * 0.095) * (accent ? 0.92 : 1.0);
    const ampDecTau = (0.065 + ampEnvNorm * ampEnvNorm * 0.16) * (accent ? 1.1 : 1.0);
    const gateFrac = 0.35 + ampEnvNorm * 0.50;
    const gate = slide ? stepDur * 1.04 : Math.max(0.02, Math.min(stepDur * gateFrac, stepDur - 0.014));
    const ampRel = 0.012 + ampEnvNorm * ampEnvNorm * 0.028;
    const subFreq = freq < 55.0 ? freq : freq * 0.5;

    holdParamAt(v.f1.Q, when);
    v.f1.Q.setTargetAtTime(q1, when, 0.003);
    v.f2.Q.setValueAtTime(0.707, when);

    holdParamAt(v.oscSaw.frequency, when);
    holdParamAt(v.oscSub.frequency, when);
    if (slide) {
      const glide = Math.min(0.055, stepDur * 0.45);
      v.oscSaw.frequency.exponentialRampToValueAtTime(freq, when + glide);
      v.oscSub.frequency.exponentialRampToValueAtTime(subFreq, when + glide);
    } else {
      const snapRatio = accent ? 1.24 : 1.15;
      v.oscSaw.frequency.exponentialRampToValueAtTime(freq * snapRatio, when + 0.0015);
      v.oscSaw.frequency.exponentialRampToValueAtTime(freq, when + 0.0085);
      v.oscSub.frequency.exponentialRampToValueAtTime(subFreq * snapRatio, when + 0.0015);
      v.oscSub.frequency.exponentialRampToValueAtTime(subFreq, when + 0.0085);
    }
    v.lastFreq = freq;

    holdParamAt(v.f1.frequency, when);
    holdParamAt(v.f2.frequency, when);
    const floorCut = Math.max(85, baseCut);
    if (!slide) {
      v.f1.frequency.linearRampToValueAtTime(peakCut, when + 0.005);
      v.f1.frequency.setTargetAtTime(floorCut, when + 0.005, fltTau);
      v.f2.frequency.linearRampToValueAtTime(peakCut, when + 0.005);
      v.f2.frequency.setTargetAtTime(floorCut, when + 0.005, fltTau);
    } else {
      const slideTarget = Math.max(90, baseCut * (accent ? 1.45 : 1.15));
      v.f1.frequency.setTargetAtTime(slideTarget, when, fltTau * 1.1);
      v.f2.frequency.setTargetAtTime(slideTarget, when, fltTau * 1.1);
    }

    const peakAmp = accent ? 0.62 : 0.48;
    const sustainAmp = peakAmp * (0.42 + ampEnvNorm * 0.30);
    holdParamAt(v.vca.gain, when);
    if (!slide) {
      v.vca.gain.linearRampToValueAtTime(peakAmp, when + 0.0045);
      v.vca.gain.setTargetAtTime(sustainAmp, when + 0.005, ampDecTau);
      v.vca.gain.setTargetAtTime(0.0001, when + gate, ampRel);
    } else {
      v.vca.gain.linearRampToValueAtTime(peakAmp * 0.85, when + 0.008);
      v.vca.gain.setTargetAtTime(sustainAmp, when + 0.01, ampDecTau * 1.2);
      v.vca.gain.setTargetAtTime(0.0001, when + gate, ampRel * 1.2);
    }
  }

  function scheduleAcidStep(freq, when, stepDur, accent, slide) {
    const v = ensureAcidVoice();
    const sy = getState().sources.synth;
    v.osc.type = sy.voice === 'acid_sqr' ? 'square' : 'sawtooth';

    const cutNorm = sy.cutoff / 100;
    const resNorm = sy.resonance / 100;
    const isAcidLine = sy.pattern === 'acid1' || sy.pattern === 'acid2';
    const fltEnvNorm = isAcidLine ? sy.fltEnv / 100 : 0.55;
    const ampEnvNorm = isAcidLine ? sy.ampEnv / 100 : 0.55;

    const baseCut = 90 * Math.pow(31, cutNorm);
    const envMult = 1.2 + fltEnvNorm * (accent ? 12.0 : 5.5);
    const peakCut = Math.min(11500, baseCut * envMult);
    const q1 = 1.0 + resNorm * 14.5 + (accent ? 2.5 : 0);
    const q2 = 0.8 + resNorm * 7.5;
    const dec = (0.04 + fltEnvNorm * fltEnvNorm * 0.42) * (accent ? 0.72 : 1.0);
    const gateFrac = 0.16 + ampEnvNorm * 0.82;
    const gate = slide ? stepDur * 1.05 : stepDur * gateFrac;
    const ampRel = 0.005 + ampEnvNorm * ampEnvNorm * 0.075;

    v.f1.Q.setValueAtTime(q1, when);
    v.f2.Q.setValueAtTime(q2, when);

    v.osc.frequency.cancelScheduledValues(when);
    if (slide) {
      v.osc.frequency.setValueAtTime(v.lastFreq, when);
      v.osc.frequency.exponentialRampToValueAtTime(freq, when + Math.min(0.065, stepDur * 0.5));
    } else {
      v.osc.frequency.setValueAtTime(freq, when);
    }
    v.lastFreq = freq;

    v.f1.frequency.cancelScheduledValues(when);
    v.f2.frequency.cancelScheduledValues(when);
    if (!slide) {
      v.f1.frequency.setValueAtTime(baseCut, when);
      v.f1.frequency.linearRampToValueAtTime(peakCut, when + 0.004);
      v.f1.frequency.exponentialRampToValueAtTime(Math.max(70, baseCut), when + dec);

      v.f2.frequency.setValueAtTime(baseCut * 1.15, when);
      v.f2.frequency.linearRampToValueAtTime(Math.min(12000, peakCut * 1.15), when + 0.004);
      v.f2.frequency.exponentialRampToValueAtTime(Math.max(80, baseCut * 1.15), when + dec);
    } else {
      v.f1.frequency.exponentialRampToValueAtTime(Math.max(70, baseCut * (accent ? 2.6 : 1.4)), when + dec);
      v.f2.frequency.exponentialRampToValueAtTime(Math.max(80, baseCut * (accent ? 2.8 : 1.5)), when + dec);
    }

    const peakAmp = accent ? 0.56 : 0.38;
    v.vca.gain.cancelScheduledValues(when);
    if (!slide) {
      v.vca.gain.setValueAtTime(0.001, when);
      v.vca.gain.linearRampToValueAtTime(peakAmp, when + 0.004);
      v.vca.gain.setTargetAtTime(0.0001, when + gate, ampRel);
    } else {
      v.vca.gain.linearRampToValueAtTime(peakAmp, when + 0.015);
      v.vca.gain.setTargetAtTime(0.0001, when + gate, ampRel * 1.35);
    }
  }

  function scheduleWholeSawNote(freq, when, noteDur, peakAmp = 0.42) {
    const ctx = getCtx();
    const inputBus = getInputBus();
    if (!ctx || !inputBus) return;
    const attack = 0.005;
    const release = Math.min(0.04, noteDur * 0.1);
    const holdEnd = Math.max(when + attack, when + noteDur - release);
    const endTime = when + noteDur;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, when);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(peakAmp, when + attack);
    env.gain.setValueAtTime(peakAmp, holdEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, endTime);

    osc.connect(env);
    env.connect(inputBus);
    osc.start(when);
    osc.stop(endTime + 0.02);
  }

  function schedulePadNote(freq, when, holdDur = 2.4, peakAmp = 0.14, pan = 0) {
    const ctx = getCtx();
    const synthBus = ensureSynthMasterGain();
    if (!ctx || !synthBus) return;

    const sy = getState().sources.synth;
    const attack = 1.35;
    const release = 2.4;
    const releaseStart = when + attack + holdDur;
    const endTime = releaseStart + release;

    const cutNorm = sy.cutoff / 100;
    const resNorm = sy.resonance / 100;

    const baseCut = 180 * Math.pow(10, cutNorm);
    const peak1 = Math.min(8200, baseCut * 4.4);
    const midDip = Math.min(4800, baseCut * 2.0);
    const peak2 = Math.min(7200, baseCut * 3.5);
    const tailCut = Math.max(95, baseCut * 0.6);
    const q1 = 1.2 + resNorm * 5.2;
    const q2 = 0.9 + resNorm * 2.6;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const oscSub = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    oscSub.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, when);
    osc2.frequency.setValueAtTime(freq, when);
    oscSub.frequency.setValueAtTime(freq * 0.5, when);
    osc1.detune.setValueAtTime(-7, when);
    osc2.detune.setValueAtTime(7, when);

    const driftLfo = ctx.createOscillator();
    const driftGain = ctx.createGain();
    driftLfo.type = 'sine';
    driftLfo.frequency.setValueAtTime(0.24 + Math.random() * 0.14, when);
    driftGain.gain.setValueAtTime(4.5, when);
    driftLfo.connect(driftGain);
    driftGain.connect(osc1.detune);
    driftGain.connect(osc2.detune);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.32, when);

    const f1 = ctx.createBiquadFilter();
    f1.type = 'lowpass';
    f1.Q.setValueAtTime(q1, when);

    const f2 = ctx.createBiquadFilter();
    f2.type = 'lowpass';
    f2.Q.setValueAtTime(q2, when);

    const tPeak1 = when + attack * 0.85;
    const tDip = when + attack + holdDur * 0.42;
    const tPeak2 = releaseStart;

    f1.frequency.setValueAtTime(baseCut, when);
    f1.frequency.exponentialRampToValueAtTime(peak1, tPeak1);
    f1.frequency.exponentialRampToValueAtTime(midDip, tDip);
    f1.frequency.exponentialRampToValueAtTime(peak2, tPeak2);
    f1.frequency.exponentialRampToValueAtTime(tailCut, endTime);

    f2.frequency.setValueAtTime(baseCut * 1.25, when);
    f2.frequency.exponentialRampToValueAtTime(Math.min(9500, peak1 * 1.2), tPeak1 + 0.18);
    f2.frequency.exponentialRampToValueAtTime(midDip * 1.15, tDip + 0.18);
    f2.frequency.exponentialRampToValueAtTime(Math.min(9000, peak2 * 1.15), tPeak2);
    f2.frequency.exponentialRampToValueAtTime(tailCut * 1.1, endTime);

    const filtLfo = ctx.createOscillator();
    const filtLfoGain = ctx.createGain();
    filtLfo.type = 'sine';
    filtLfo.frequency.setValueAtTime(0.38 + Math.random() * 0.2, when);
    filtLfoGain.gain.setValueAtTime(baseCut * 0.32, when);
    filtLfo.connect(filtLfoGain);
    filtLfoGain.connect(f1.frequency);

    const stopAt = endTime + 0.08;
    const safePeak = peakAmp * 0.78;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0, when);
    env.gain.linearRampToValueAtTime(safePeak, when + attack);
    env.gain.linearRampToValueAtTime(safePeak * 0.92, releaseStart);
    env.gain.exponentialRampToValueAtTime(0.0001, endTime);
    env.gain.linearRampToValueAtTime(0.0, stopAt - 0.01);

    osc1.connect(f1);
    osc2.connect(f1);
    oscSub.connect(subGain);
    subGain.connect(f1);
    f1.connect(f2);
    f2.connect(env);

    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(pan, when);
      env.connect(panner);
      panner.connect(synthBus);
    } else {
      env.connect(synthBus);
    }

    activePadEnvs.add(env);
    osc1.start(when);
    osc2.start(when);
    oscSub.start(when);
    driftLfo.start(when);
    filtLfo.start(when);

    osc1.stop(stopAt);
    osc2.stop(stopAt);
    oscSub.stop(stopAt);
    driftLfo.stop(stopAt);
    filtLfo.stop(stopAt);

    osc1.onended = () => {
      activePadEnvs.delete(env);
      try { env.disconnect(); } catch {}
    };
  }

  function scheduleSimpleSawPadNote(freq, when, holdDur, peakAmp = 0.14) {
    const ctx = getCtx();
    const synthBus = ensureSynthMasterGain();
    if (!ctx || !synthBus) return;

    const sy = getState().sources.synth;
    const cutNorm = sy.cutoff / 100;
    const resNorm = sy.resonance / 100;
    const cutoff = 280 * Math.pow(29.3, cutNorm);
    const q = 0.7 + resNorm * 3.8;

    const attack = 0.32;
    const release = 0.55;
    const releaseStart = when + attack + Math.max(0.25, holdDur);
    const endTime = releaseStart + release;
    const stopAt = endTime + 0.06;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, when);
    osc2.frequency.setValueAtTime(freq, when);
    osc1.detune.setValueAtTime(-7, when);
    osc2.detune.setValueAtTime(7, when);

    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(cutoff, when);
    filt.Q.setValueAtTime(q, when);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0, when);
    env.gain.linearRampToValueAtTime(peakAmp, when + attack);
    env.gain.setValueAtTime(peakAmp, releaseStart);
    env.gain.exponentialRampToValueAtTime(0.0001, endTime);
    env.gain.linearRampToValueAtTime(0.0, stopAt - 0.01);

    osc1.connect(filt);
    osc2.connect(filt);
    filt.connect(env);
    env.connect(synthBus);

    activePadEnvs.add(env);
    osc1.start(when);
    osc2.start(when);
    osc1.stop(stopAt);
    osc2.stop(stopAt);

    osc1.onended = () => {
      activePadEnvs.delete(env);
      try { env.disconnect(); } catch {}
    };
  }

  function scheduleGuitarNote(freq, when, holdDur = 1.15, peakAmp = 0.28) {
    const ctx = getCtx();
    const synthBus = ensureSynthMasterGain();
    if (!ctx || !synthBus || freq < 55 || freq > 2600) return;

    const sr = ctx.sampleRate;
    const sy = getState().sources.synth;
    const cutNorm = sy.cutoff / 100;
    const resNorm = sy.resonance / 100;

    const dur = Math.min(2.6, Math.max(0.55, holdDur + 0.55));
    const totalSamples = Math.floor(dur * sr);
    const period = sr / freq;
    const N = Math.max(8, Math.floor(period));
    const frac = period - N;
    const buf = ctx.createBuffer(1, totalSamples, sr);
    const out = buf.getChannelData(0);

    const ring = new Float32Array(N + 2);
    const pickDelay = Math.max(1, Math.round(N * 0.18));
    const raw = new Float32Array(N + 2);
    let lp = 0;
    const excAlpha = 0.42 + cutNorm * 0.45;
    for (let i = 0; i < N + 2; i++) {
      const rnd = Math.random() * 2 - 1;
      lp += excAlpha * (rnd - lp);
      raw[i] = lp;
    }
    for (let i = 0; i < N + 2; i++) {
      const delayed = i >= pickDelay ? raw[i - pickDelay] : 0;
      ring[i] = (raw[i] - 0.65 * delayed) * 0.9;
    }

    const decay = Math.min(0.9975, 0.9915 + 0.0045 * Math.min(1, 220 / freq));
    const bright = 0.35 + cutNorm * 0.42;
    let idx = 0;
    let prevSample = 0;
    let apState = 0;
    const apCoeff = (1 - frac) / (1 + frac);

    for (let i = 0; i < totalSamples; i++) {
      const s0 = ring[idx];
      const s1 = ring[(idx + 1) % N];
      const damped = decay * (bright * s0 + (1 - bright) * s1);
      const tuned = apCoeff * (damped - apState) + prevSample;
      prevSample = damped;
      apState = tuned;
      ring[idx] = tuned;
      out[i] = tuned;
      idx = (idx + 1) % N;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.setValueAtTime(82, when);

    const pickup = ctx.createBiquadFilter();
    pickup.type = 'peaking';
    pickup.frequency.setValueAtTime(2200 + cutNorm * 1600, when);
    pickup.Q.setValueAtTime(1.1 + resNorm * 2.4, when);
    pickup.gain.setValueAtTime(2.5 + resNorm * 4.0, when);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(4200 + cutNorm * 4800, when);
    lpf.Q.setValueAtTime(0.707, when);

    const env = ctx.createGain();
    const relStart = when + Math.max(0.2, holdDur);
    const endTime = when + dur;
    env.gain.setValueAtTime(peakAmp, when);
    env.gain.setValueAtTime(peakAmp, relStart);
    env.gain.exponentialRampToValueAtTime(0.0001, endTime);

    src.connect(hpf);
    hpf.connect(pickup);
    pickup.connect(lpf);
    lpf.connect(env);
    env.connect(synthBus);

    activePadEnvs.add(env);
    src.start(when);
    src.stop(endTime + 0.02);
    src.onended = () => {
      activePadEnvs.delete(env);
      try { env.disconnect(); } catch {}
    };
  }

  function schedulePluckNote(freq, when, duration = 0.45) {
    const ctx = getCtx();
    const synthBus = ensureSynthMasterGain();
    if (!ctx || !synthBus) return;

    const env = ctx.createGain();
    env.connect(synthBus);
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, when);
    osc2.frequency.setValueAtTime(freq * 2.002, when);
    filt.frequency.setValueAtTime(3400, when);
    filt.frequency.exponentialRampToValueAtTime(380, when + 0.35);
    env.gain.setValueAtTime(0.001, when);
    env.gain.linearRampToValueAtTime(0.42, when + 0.006);
    env.gain.exponentialRampToValueAtTime(0.001, when + duration);

    osc1.connect(filt);
    osc2.connect(filt);
    filt.connect(env);
    osc1.start(when);
    osc2.start(when);
    osc1.stop(when + duration + 0.05);
    osc2.stop(when + duration + 0.05);
  }

  let strumToggle = 0;

  function scheduleGuitarStrum(
    freqs,
    when,
    { direction = 'down', holdDur = 0.85, peakAmp = 0.16, spreadSec = 0.017, mute = false } = {}
  ) {
    const ordered = direction === 'up' ? [...freqs].reverse() : freqs;
    const n = ordered.length;
    const effHold = mute ? Math.min(0.14, holdDur * 0.35) : holdDur;
    ordered.forEach((f, idx) => {
      // Slight human strum-rake acceleration + micro-jitter
      const jitter = (Math.random() - 0.5) * 0.0025;
      const t = Math.max(when, when + idx * spreadSec + jitter);
      // Down-strums emphasize bass/root slightly; up-strums emphasize treble shimmer
      const posWeight =
        direction === 'up'
          ? 1.05 - (idx / Math.max(1, n - 1)) * 0.25
          : 1.08 - (idx / Math.max(1, n - 1)) * 0.22;
      const amp = peakAmp * posWeight * (mute ? 0.62 : 1.0);
      scheduleGuitarNote(f, t, effHold, amp);
    });
  }

  function triggerNoteNow(freq, duration = 0.45) {
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const voice = getState().sources.synth.voice;

    if (voice === 'acid_saw' || voice === 'acid_sqr') {
      scheduleAcidStep(freq * 0.5, now, duration, true, false);
    } else if (voice === 'sh101') {
      scheduleSh101Step(freq * 0.5, now, duration, true, false);
    } else if (voice === 'guitar') {
      scheduleGuitarNote(freq * 0.5, now, Math.max(0.95, duration * 1.8), 0.34);
    } else if (voice === 'guitar_strum') {
      // Open-voiced 6-string Jazzmaster maj9 chord rooted one octave below key
      const root = freq * 0.5;
      const chordFreqs = [
        root,
        root * Math.pow(2, 7 / 12),   // 5th
        root * 2,                     // octave
        root * Math.pow(2, 16 / 12),  // major 3rd
        root * Math.pow(2, 19 / 12),  // high 5th
        root * Math.pow(2, 26 / 12),  // lush 9th
      ];
      const dir = (strumToggle++ % 2 === 0) ? 'down' : 'up';
      scheduleGuitarStrum(chordFreqs, now, {
        direction: dir,
        holdDur: Math.max(1.05, duration * 2.0),
        peakAmp: 0.16,
        spreadSec: dir === 'down' ? 0.018 : 0.013,
      });
    } else if (voice === 'saw_pad') {
      scheduleSimpleSawPadNote(freq, now, Math.max(0.85, duration), 0.22);
    } else if (voice === 'pad') {
      schedulePadNote(freq, now, Math.max(1.2, duration), 0.24, 0);
    } else {
      schedulePluckNote(freq, now, duration);
    }
  }

  function silenceMonoVoices(tau = 0.015) {
    const ctx = getCtx();
    if (!ctx) return;
    if (acidVoice) acidVoice.vca.gain.setTargetAtTime(0.0, ctx.currentTime, tau);
    if (sh101Voice) sh101Voice.vca.gain.setTargetAtTime(0.0, ctx.currentTime, tau);
  }

  function fadeOutActivePads() {
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const env of activePadEnvs) {
      try {
        const cur = env.gain.value;
        env.gain.cancelScheduledValues(now);
        env.gain.setValueAtTime(cur, now);
        env.gain.setTargetAtTime(0.0, now, 0.08);
      } catch {}
    }
  }

  function advanceSequencer(stepState) {
    const ctx = getCtx();
    if (!ctx) return;
    const s = getState();
    const bpm = s.tempo.bpm;
    const sy = s.sources.synth;
    const patVal = sy.pattern;

    if (patVal === 'whole_saw') {
      const barDur = (60.0 / bpm) * 4.0;
      while (stepState.nextTime < ctx.currentTime + 0.2) {
        scheduleWholeSawNote(110.0, stepState.nextTime, barDur * 0.94, 0.42);
        stepState.nextTime += barDur;
        stepState.step++;
      }
      return;
    }

    if (isGuitarPattern(patVal)) {
      const eighthDur = (60.0 / bpm) * 0.5;
      if (patVal === 'guitar_strum') {
        // Classic dreampop / shoegaze 8th-note strumming pattern: D - D U - U D U
        // (1 = down accent, 2 = down, 3 = up, 4 = soft ghost up, 0 = rest)
        const strumSeq = [1, 0, 2, 3, 0, 3, 2, 4];
        while (stepState.nextTime < ctx.currentTime + 0.16) {
          const chords = sy.guitarChords;
          const barIdx = Math.floor(stepState.step / 8) % chords.length;
          const stepInBar = stepState.step % 8;
          const chord = chords[barIdx];
          const stroke = strumSeq[stepInBar];
          if (stroke > 0) {
            const freqs = chord.map((m) => midiToFreq(m));
            const isUp = stroke === 3 || stroke === 4;
            const isAccent = stroke === 1;
            const isGhost = stroke === 4;
            scheduleGuitarStrum(
              isUp ? freqs.slice(2) : freqs,
              stepState.nextTime,
              {
                direction: isUp ? 'up' : 'down',
                holdDur: isAccent ? eighthDur * 3.8 : (isUp ? eighthDur * 2.2 : eighthDur * 2.8),
                peakAmp: isAccent ? 0.17 : (isGhost ? 0.11 : 0.14),
                spreadSec: isUp ? 0.012 : 0.017,
                mute: isGhost,
              }
            );
          }
          stepState.nextTime += eighthDur;
          stepState.step++;
        }
        return;
      }

      const arpOrder = [null, 2, 4, 5, 3, 4, 5, 2];
      while (stepState.nextTime < ctx.currentTime + 0.16) {
        const chords = sy.guitarChords;
        const barIdx = Math.floor(stepState.step / 8) % chords.length;
        const stepInBar = stepState.step % 8;
        const chord = chords[barIdx];
        if (stepInBar === 0) {
          chord.forEach((midi, sIdx) => {
            scheduleGuitarNote(
              midiToFreq(midi),
              stepState.nextTime + sIdx * 0.014,
              eighthDur * 5.2,
              sIdx === 0 ? 0.22 : 0.16
            );
          });
        } else {
          const sIdx = arpOrder[stepInBar] % chord.length;
          scheduleGuitarNote(
            midiToFreq(chord[sIdx]),
            stepState.nextTime,
            eighthDur * 3.0,
            stepInBar === 4 ? 0.23 : 0.19
          );
        }
        stepState.nextTime += eighthDur;
        stepState.step++;
      }
      return;
    }

    if (isPadPattern(patVal)) {
      const useSimpleSaw = patVal === 'detuned_saw_pad' || sy.voice === 'saw_pad';
      const chordDur = (60.0 / bpm) * 8.0;
      const holdDur = useSimpleSaw ? Math.max(1.2, chordDur - 0.55) : Math.max(1.8, chordDur - 0.8);
      const pans = [-0.45, -0.15, 0.15, 0.45];
      while (stepState.nextTime < ctx.currentTime + 0.25) {
        const chord = sy.padChords[stepState.step % sy.padChords.length];
        chord.forEach((midi, i) => {
          if (useSimpleSaw) {
            scheduleSimpleSawPadNote(midiToFreq(midi), stepState.nextTime, holdDur, 0.11);
          } else {
            schedulePadNote(
              midiToFreq(midi),
              stepState.nextTime + i * 0.06,
              holdDur,
              0.125,
              pans[i % pans.length]
            );
          }
        });
        stepState.nextTime += chordDur;
        stepState.step++;
      }
      return;
    }

    const stepDur = 60.0 / bpm / 4.0;
    const steps = sy.acidSteps;
    while (stepState.nextTime < ctx.currentTime + 0.12) {
      const idx = stepState.step % steps.length;
      const step = steps[idx];
      const prevStep = steps[(idx + 15) % 16];
      if (step && step.n !== null) {
        const freq = midiToFreq(step.n);
        const voice = sy.voice;
        if (voice === 'acid_saw' || voice === 'acid_sqr') {
          scheduleAcidStep(freq, stepState.nextTime, stepDur, Boolean(step.a), Boolean(prevStep && prevStep.s));
        } else if (voice === 'sh101') {
          scheduleSh101Step(freq, stepState.nextTime, stepDur, Boolean(step.a), Boolean(prevStep && prevStep.s));
        } else if (voice === 'guitar') {
          scheduleGuitarNote(freq * 2, stepState.nextTime, Math.max(0.55, stepDur * 3.5), step.a ? 0.30 : 0.22);
        } else if (voice === 'guitar_strum') {
          const root = freq * 2;
          const dir = (stepState.step % 2 === 0) ? 'down' : 'up';
          scheduleGuitarStrum(
            [root, root * Math.pow(2, 7 / 12), root * 2, root * Math.pow(2, 16 / 12), root * Math.pow(2, 26 / 12)],
            stepState.nextTime,
            {
              direction: dir,
              holdDur: Math.max(0.45, stepDur * 3.2),
              peakAmp: step.a ? 0.16 : 0.12,
              spreadSec: dir === 'down' ? 0.015 : 0.011,
            }
          );
        } else if (voice === 'saw_pad') {
          scheduleSimpleSawPadNote(freq * 2, stepState.nextTime, Math.max(0.6, stepDur * 3), 0.13);
        } else if (voice === 'pad') {
          schedulePadNote(freq * 2, stepState.nextTime, Math.max(1.2, stepDur * 4), 0.14, 0);
        } else {
          schedulePluckNote(freq * 2, stepState.nextTime, stepDur * 1.6);
        }
      }
      stepState.nextTime += stepDur;
      stepState.step++;
    }
  }

  return {
    ensureSynthMasterGain,
    triggerNoteNow,
    silenceMonoVoices,
    fadeOutActivePads,
    advanceSequencer,
  };
}
