/**
 * Unified Zero-Shadow-State WebAudio, WASM AudioWorklet, Sample Player, Mic,
 * Phase-Locked Sequencer, and Diagnostic Test Signal Driver (`createAudioDriver`).
 *
 * Shared directly by both WebAssembly Pedalboard Auditioner and faust2zd2 Studio IDE:
 *  - Reads live signal values via `.peek()` / `stores.peekAudioSnapshot()` (zero shadow state)
 *  - Hydrates AudioWorklet directly from `stores` on boot
 *  - Supports both multi-slot pedalboard chains (`addSlot`/`removeSlot`/`reorderSlots`)
 *    and Studio single-kernel live preview hot-swap (`loadRawWasmSlot`)
 */

import { clamp } from '../core/fp.js';
import { paramToCoeff } from '../core/dsp-params.js';
import { isPadPattern } from '../core/constants.js';
import { createSynthRack } from './synth-voices.js';
import { createDrumRack } from './drum-voices.js';

function setAudioSessionType(type) {
  try {
    if (typeof navigator !== 'undefined' && navigator.audioSession && 'type' in navigator.audioSession) {
      navigator.audioSession.type = type;
    }
  } catch {}
}

export function unlockAudioContextSync(ctx) {
  if (!ctx) return;
  try {
    const p = ctx.resume();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {}
  try {
    const buf = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {}
}

/**
 * Standardizes signal-store action callbacks for `createAudioDriver` across Auditioner and Studio.
 */
export function createStandardAudioCallbacks(bench, extras = {}) {
  const { telemetry, sources } = bench;
  return {
    onAudioStatus: (st) => telemetry.setAudioStatus(st),
    onMeters: (m) => telemetry.recordMeters(m),
    onScopeFrame: (frame) => telemetry.recordScopeFrame(frame),
    onSamplePlayhead: (sec) => sources.sample.setPlayhead(sec),
    onSampleEnded: () => sources.sample.setState({ playing: false, currentTime: 0 }),
    onDrumPadFlash: (voice) => sources.drums.flashPad(voice, 85),
    ...extras,
  };
}

export function createAudioDriver(stores, callbacks = {}, options = {}) {
  const {
    onAudioStatus = () => {},
    onMeters = () => {},
    onScopeFrame = () => {},
    onSlotError = null,
    onSamplePlayhead = () => {},
    onSampleEnded = () => {},
    onDrumPadFlash = () => {},
  } = callbacks;
  const {
    scopeByteTimeDomain = false,
    shouldReadScope = () =>
      !(typeof window !== 'undefined' && window.innerWidth <= 860 && stores.ui && !stores.ui.masterOpen.peek()),
  } = options;

  let ctx = null;
  let worklet = null;
  let inputBus = null;
  let analyser = null;
  let audioReady = false;
  let audioInitPromise = null;

  const wasmCache = new Map();     // slug -> ArrayBuffer
  const sampleBuffers = new Map(); // url -> AudioBuffer
  let currentBuffer = null;
  let sampleNode = null;
  let sampleOffset = 0;
  let sampleStartTime = 0;

  let micStream = null;
  let micNode = null;
  let externalInsertNode = null;
  let activeSignalNodes = [];

  let synthTimer = null;
  let drumTimer = null;
  const synthClock = { step: 0, nextTime: 0 };
  const drumClock = { step: 0, nextTime: 0 };

  let slotOpQueue = Promise.resolve();
  let rafId = null;

  const synthRack = createSynthRack({
    getCtx: () => ctx,
    getInputBus: () => inputBus,
    getState: () => stores.peekAudioSnapshot(),
  });

  const drumRack = createDrumRack({
    getCtx: () => ctx,
    getInputBus: () => inputBus,
    getState: () => stores.peekAudioSnapshot(),
    onPadFlash: onDrumPadFlash,
  });

  function reportContextStatus() {
    if (!ctx) {
      onAudioStatus({ state: 'idle', sampleRate: 44100, error: null });
      return;
    }
    onAudioStatus({
      state: ctx.state,
      sampleRate: ctx.sampleRate || 44100,
      error: null,
    });
  }

  function postMaster(master) {
    if (!worklet) return;
    worklet.port.postMessage({
      type: 'setMaster',
      globalBypass: master.globalBypass,
      inputGain: master.inputGainPct / 100,
      outputGain: master.outputGainPct / 100,
      masterMix: master.masterMixPct / 100,
    });
  }

  function syncMixBuses() {
    if (!ctx) return;
    synthRack.ensureSynthMasterGain();
    drumRack.ensureDrumMasterGain();
  }

  function syncSynthFilter() {
    if (!ctx) return;
    synthRack.updateLiveFilter();
  }

  function postSlotBpm(slotId, bpm) {
    if (!worklet) return;
    const qtrMs = 60000.0 / clamp(40, 300, bpm);
    worklet.port.postMessage({
      type: 'setParam',
      slotId,
      coeffSlot: 15,
      coeff: qtrMs,
    });
  }

  function postSlotParam(slotId, coeffSlot, coeff) {
    if (!worklet) return;
    worklet.port.postMessage({
      type: 'setParam',
      slotId,
      coeffSlot,
      coeff,
    });
  }

  function postSlotBypass(slotId, bypassed) {
    if (!worklet) return;
    worklet.port.postMessage({
      type: 'setBypass',
      slotId,
      bypassed: Boolean(bypassed),
    });
  }

  async function fetchWasmBytes(fx) {
    if (wasmCache.has(fx.slug)) return wasmCache.get(fx.slug);
    const res = await fetch(fx.wasmUrl);
    if (!res.ok) throw new Error(`Failed to fetch ${fx.wasmUrl}: ${res.status}`);
    const buf = await res.arrayBuffer();
    wasmCache.set(fx.slug, buf);
    return buf;
  }

  async function instantiateSlotImmediate(slot, insertIndex, bpm) {
    if (!worklet) return;
    const wasmBytes = await fetchWasmBytes(slot.effect);
    const chainItems = stores.chain ? stores.chain.slots.peek() : null;
    const liveSlot = Array.isArray(chainItems) ? chainItems.find((x) => x.id === slot.id) : null;
    if (!liveSlot || !worklet) return;

    const params = liveSlot.effect.params.map((p) => ({
      slot: p.slot,
      coeff: paramToCoeff(p, liveSlot.values[p.index]),
    }));

    worklet.port.postMessage({
      type: 'addSlot',
      slotId: liveSlot.id,
      slug: liveSlot.slug,
      wasmBytes: wasmBytes.slice(0),
      params,
      bypassed: liveSlot.bypassed,
      insertIndex,
    });
    postSlotBpm(liveSlot.id, bpm);
  }

  function enqueueSlotOp(fn) {
    slotOpQueue = slotOpQueue.then(fn).catch((err) => {
      console.error('WASM slot queue error:', err);
    });
    return slotOpQueue;
  }

  function addSlot(slot, insertIndex, bpm) {
    return enqueueSlotOp(async () => {
      await instantiateSlotImmediate(slot, insertIndex, bpm);
      const chainItems = stores.chain ? stores.chain.slots.peek() : null;
      if (worklet && Array.isArray(chainItems)) {
        worklet.port.postMessage({
          type: 'reorderSlots',
          order: chainItems.map((x) => x.id),
        });
      }
    });
  }

  function loadRawWasmSlot(wasmBuffer, { slotId = 'studio-draft', slug = 'draft', params = [], bpm = 120 } = {}) {
    if (!worklet) return;
    worklet.port.postMessage({ type: 'clearSlots' });
    worklet.port.postMessage({
      type: 'addSlot',
      slotId,
      slug,
      wasmBytes: wasmBuffer,
      params,
      bypassed: false,
    });
    postSlotBpm(slotId, bpm);
  }

  function removeSlot(slotId) {
    if (!worklet) return;
    worklet.port.postMessage({ type: 'removeSlot', slotId });
  }

  function detachExternalInsertNode() {
    if (!externalInsertNode) return;
    try { inputBus?.disconnect(externalInsertNode); } catch {}
    try { externalInsertNode.disconnect(); } catch {}
    if (typeof externalInsertNode.destroy === 'function') {
      try { externalInsertNode.destroy(); } catch {}
    }
    externalInsertNode = null;
    if (inputBus && worklet) {
      try { inputBus.connect(worklet); } catch {}
    }
  }

  function attachExternalInsertNode(node) {
    if (!inputBus || !worklet || !node) return;
    detachExternalInsertNode();
    clearSlots();
    try { inputBus.disconnect(worklet); } catch {}
    inputBus.connect(node);
    node.connect(worklet);
    externalInsertNode = node;
  }

  function setExternalParam(address, value) {
    if (externalInsertNode && address && typeof externalInsertNode.setParamValue === 'function') {
      externalInsertNode.setParamValue(address, value);
    }
  }

  function clearSlots() {
    detachExternalInsertNode();
    if (!worklet) return;
    worklet.port.postMessage({ type: 'clearSlots' });
  }

  function reorderSlots(order) {
    if (!worklet) return;
    worklet.port.postMessage({ type: 'reorderSlots', order });
  }

  function resetAllAudio() {
    if (!worklet) return;
    worklet.port.postMessage({ type: 'resetAllAudio' });
  }

  function startTelemetryLoop() {
    if (rafId !== null || typeof requestAnimationFrame === 'undefined') return;
    const floatTimeBuf = new Float32Array(512);
    const byteTimeBuf = new Uint8Array(512);
    const freqBuf = new Uint8Array(512);
    let lastDraw = 0;

    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      if (typeof document !== 'undefined' && document.hidden) return;
      if (now - lastDraw < 33) return; // ~30 FPS cap
      lastDraw = now;

      if (stores.sources.sample.playing.peek() && currentBuffer) {
        onSamplePlayhead(getSamplePlayhead());
      }

      if (!analyser || !ctx || ctx.state !== 'running') return;
      if (!shouldReadScope()) return;

      if (stores.telemetry.scopeMode.peek() === 'scope') {
        if (scopeByteTimeDomain) {
          analyser.getByteTimeDomainData(byteTimeBuf);
          onScopeFrame({ timeData: byteTimeBuf, freqData: null });
        } else {
          analyser.getFloatTimeDomainData(floatTimeBuf);
          onScopeFrame({ timeData: floatTimeBuf, freqData: null });
        }
      } else {
        analyser.getByteFrequencyData(freqBuf);
        onScopeFrame({ timeData: null, freqData: freqBuf });
      }
    };
    rafId = requestAnimationFrame(tick);
  }

  async function ensureStarted() {
    if (audioReady && ctx) {
      if (ctx.state !== 'running') {
        try { await ctx.resume(); } catch {}
      }
      reportContextStatus();
      return ctx;
    }

    if (audioInitPromise) {
      if (ctx && ctx.state !== 'running') unlockAudioContextSync(ctx);
      return audioInitPromise;
    }

    setAudioSessionType('playback');
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      const msg = 'Audio Error: Web Audio not supported';
      onAudioStatus({ state: 'error', sampleRate: 44100, error: msg });
      throw new Error(msg);
    }

    let nextCtx;
    try {
      nextCtx = new AudioCtx({ sampleRate: 44100 });
    } catch {
      nextCtx = new AudioCtx();
    }
    ctx = nextCtx;
    ctx.addEventListener('statechange', reportContextStatus);
    unlockAudioContextSync(ctx);

    audioInitPromise = (async () => {
      try {
        if (!ctx.audioWorklet) {
          const msg = window.isSecureContext
            ? 'Audio Error: AudioWorklet not supported'
            : 'Audio Error: HTTPS required for AudioWorklet';
          onAudioStatus({ state: 'error', sampleRate: ctx.sampleRate || 44100, error: msg });
          throw new Error(msg);
        }

        await ctx.audioWorklet.addModule('worklet-processor.js');

        const nextInputBus = ctx.createGain();
        const nextWorklet = new AudioWorkletNode(ctx, 'stomphacks-processor', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        const nextAnalyser = ctx.createAnalyser();
        nextAnalyser.fftSize = 1024;
        nextAnalyser.smoothingTimeConstant = 0.78;

        nextInputBus.connect(nextWorklet);
        nextWorklet.connect(nextAnalyser);
        nextAnalyser.connect(ctx.destination);

        nextWorklet.port.onmessage = (ev) => {
          const msg = ev.data;
          if (!msg) return;
          if (msg.type === 'meters') {
            onMeters(msg);
          } else if (msg.type === 'slotError') {
            console.error('WASM slot error:', msg);
            if (onSlotError) {
              onSlotError(msg.error);
            } else {
              onAudioStatus({
                state: 'error',
                sampleRate: ctx?.sampleRate || 44100,
                error: `WASM Error: ${msg.error}`,
              });
            }
          }
        };

        inputBus = nextInputBus;
        worklet = nextWorklet;
        analyser = nextAnalyser;
        audioReady = true;

        // Hydrate AudioWorklet directly from signal stores (zero shadow state)
        postMaster(stores.master.workletMasterSnapshot.peek());
        syncMixBuses();
        const initialSlots = stores.chain ? stores.chain.slots.peek() : null;
        if (Array.isArray(initialSlots) && initialSlots.length > 0) {
          await enqueueSlotOp(async () => {
            const items = stores.chain ? stores.chain.slots.peek() : [];
            const bpm = stores.tempo.bpm.peek();
            for (let i = 0; i < items.length; i++) {
              await instantiateSlotImmediate(items[i], i, bpm);
            }
          });
        }

        if (ctx.state !== 'running') {
          try { await ctx.resume(); } catch {}
        }
        reportContextStatus();
        startTelemetryLoop();
        return ctx;
      } catch (err) {
        audioInitPromise = null;
        if (!audioReady) {
          try { ctx.close(); } catch {}
          ctx = null;
        }
        console.error('Audio init failed:', err);
        onAudioStatus({
          state: 'error',
          sampleRate: 44100,
          error: `Audio Error: ${err?.message || err}`,
        });
        throw err;
      }
    })();

    return audioInitPromise;
  }

  // ---- Sample Player ----
  function stopSampleNodeOnly() {
    if (sampleNode) {
      try {
        sampleNode.onended = null;
        sampleNode.stop();
        sampleNode.disconnect();
      } catch {}
      sampleNode = null;
    }
  }

  function getSamplePlayhead() {
    if (!currentBuffer) return 0;
    const dur = currentBuffer.duration;
    const smp = stores.sources.sample;
    if (!smp.playing.peek() || !ctx) return sampleOffset;
    const elapsed = ctx.currentTime - sampleStartTime;
    const pos = sampleOffset + elapsed;
    return smp.loop.peek() && dur > 0 ? pos % dur : Math.min(pos, dur);
  }

  async function loadSampleUrl(url) {
    await ensureStarted();
    if (sampleBuffers.has(url)) {
      currentBuffer = sampleBuffers.get(url);
      sampleOffset = 0;
      return currentBuffer.duration;
    }
    const res = await fetch(url);
    const arr = await res.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arr);
    sampleBuffers.set(url, audioBuf);
    currentBuffer = audioBuf;
    sampleOffset = 0;
    return audioBuf.duration;
  }

  async function decodeLocalFile(file) {
    await ensureStarted();
    const arr = await file.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arr);
    currentBuffer = audioBuf;
    sampleOffset = 0;
    return audioBuf.duration;
  }

  async function playSample() {
    await ensureStarted();
    const smp = stores.sources.sample;
    const selUrl = smp.selectedUrl.peek();
    if (!currentBuffer && selUrl && selUrl !== '__custom__') {
      await loadSampleUrl(selUrl);
    }
    if (!currentBuffer) return null;

    stopSampleNodeOnly();
    const src = ctx.createBufferSource();
    src.buffer = currentBuffer;
    src.loop = smp.loop.peek();
    src.connect(inputBus);

    const dur = currentBuffer.duration;
    const offset = sampleOffset >= dur - 0.02 ? 0 : sampleOffset;
    sampleOffset = offset;
    sampleStartTime = ctx.currentTime;
    sampleNode = src;

    src.onended = () => {
      if (sampleNode === src && !smp.loop.peek()) {
        sampleNode = null;
        sampleOffset = 0;
        onSampleEnded();
      }
    };

    src.start(0, offset);
    return { duration: dur, currentTime: offset };
  }

  function pauseSample() {
    const pos = getSamplePlayhead();
    sampleOffset = pos;
    stopSampleNodeOnly();
    return pos;
  }

  async function scrubSample(frac) {
    if (!currentBuffer) return null;
    const clampedFrac = clamp(0, 1, frac);
    sampleOffset = clampedFrac * currentBuffer.duration;
    if (stores.sources.sample.playing.peek()) {
      await playSample();
    }
    return sampleOffset;
  }

  function setSampleLoop(loop) {
    if (sampleNode) sampleNode.loop = Boolean(loop);
  }

  // ---- Phase-Locked Synth & 808/909 Sequencers ----
  async function startSynthSequencer() {
    await ensureStarted();
    if (synthTimer) return;
    const isPad = isPadPattern(stores.sources.synth.pattern.peek());
    if (drumTimer && drumClock.nextTime > ctx.currentTime - 0.05) {
      synthClock.step = isPad ? 0 : drumClock.step % 16;
      synthClock.nextTime = drumClock.nextTime;
    } else {
      synthClock.step = 0;
      synthClock.nextTime = ctx.currentTime + 0.04;
    }
    synthTimer = setInterval(() => synthRack.advanceSequencer(synthClock), 25);
  }

  function stopSynthSequencer() {
    if (synthTimer) {
      clearInterval(synthTimer);
      synthTimer = null;
    }
    synthRack.silenceMonoVoices(0.015);
    synthRack.fadeOutActivePads();
  }

  function resetSynthPatternPhase() {
    synthRack.silenceMonoVoices(0.02);
    synthRack.fadeOutActivePads();
    if (synthTimer && ctx) {
      const isPad = isPadPattern(stores.sources.synth.pattern.peek());
      if (drumTimer && drumClock.nextTime > ctx.currentTime - 0.05) {
        synthClock.step = isPad ? 0 : drumClock.step % 16;
        synthClock.nextTime = drumClock.nextTime;
      } else {
        synthClock.step = 0;
        synthClock.nextTime = ctx.currentTime + 0.04;
      }
    }
  }

  async function startDrumSequencer() {
    await ensureStarted();
    if (drumTimer) return;
    const isPad = isPadPattern(stores.sources.synth.pattern.peek());
    if (synthTimer && !isPad && synthClock.nextTime > ctx.currentTime - 0.05) {
      drumClock.step = synthClock.step % 16;
      drumClock.nextTime = synthClock.nextTime;
    } else {
      drumClock.step = 0;
      drumClock.nextTime = ctx.currentTime + 0.04;
    }
    drumTimer = setInterval(() => drumRack.advanceSequencer(drumClock), 25);
  }

  function stopDrumSequencer() {
    if (drumTimer) {
      clearInterval(drumTimer);
      drumTimer = null;
    }
  }

  function resetDrumPatternPhase() {
    if (drumTimer && ctx) {
      const isPad = isPadPattern(stores.sources.synth.pattern.peek());
      if (synthTimer && !isPad && synthClock.nextTime > ctx.currentTime - 0.05) {
        drumClock.step = synthClock.step % 16;
        drumClock.nextTime = synthClock.nextTime;
      } else {
        drumClock.step = 0;
        drumClock.nextTime = ctx.currentTime + 0.04;
      }
    }
  }

  async function triggerSynthNote(freq) {
    await ensureStarted();
    synthRack.triggerNoteNow(freq);
  }

  async function triggerDrumPad(voice) {
    await ensureStarted();
    drumRack.scheduleDrumVoice(voice, ctx.currentTime + 0.005, true);
    onDrumPadFlash(voice);
  }

  // ---- Live Mic / Guitar ----
  async function startMic(deviceId) {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Live input requires HTTPS & mic support');
    }
    setAudioSessionType('play-and-record');
    await ensureStarted();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    const node = ctx.createMediaStreamSource(stream);
    node.connect(inputBus);
    micStream = stream;
    micNode = node;

    const allDevices = await navigator.mediaDevices.enumerateDevices();
    return allDevices
      .filter((d) => d.kind === 'audioinput')
      .map((d) => ({
        deviceId: d.deviceId,
        label: d.label || `Audio Input (${d.deviceId.slice(0, 6)})`,
      }));
  }

  function stopMic() {
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    if (micNode) {
      try { micNode.disconnect(); } catch {}
      micNode = null;
    }
    setAudioSessionType('playback');
  }

  // ---- Diagnostic Test Signals (Impulse, Log Sine Sweep, Chord, White Noise) ----
  function stopTestSignals() {
    for (const n of activeSignalNodes) {
      try {
        if (n.stop) n.stop();
        n.disconnect();
      } catch {}
    }
    activeSignalNodes = [];
  }

  async function triggerTestSignal(kind) {
    if (kind === 'stop') {
      stopTestSignals();
      return;
    }
    await ensureStarted();

    if (kind === 'impulse') {
      const buf = ctx.createBuffer(2, 128, ctx.sampleRate);
      buf.getChannelData(0)[0] = 0.9;
      buf.getChannelData(1)[0] = 0.9;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(inputBus);
      src.start();
      return;
    }

    if (kind === 'sweep') {
      stopTestSignals();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(20, now);
      osc.frequency.exponentialRampToValueAtTime(20000, now + 2.0);
      g.gain.setValueAtTime(0.32, now);
      g.gain.setValueAtTime(0.32, now + 1.95);
      g.gain.linearRampToValueAtTime(0.0001, now + 2.0);
      osc.connect(g);
      g.connect(inputBus);
      osc.start(now);
      osc.stop(now + 2.02);
      activeSignalNodes.push(osc, g);
      return;
    }

    if (kind === 'chord') {
      if (activeSignalNodes.length > 0) {
        stopTestSignals();
        return;
      }
      const g = ctx.createGain();
      g.gain.value = 0.14;
      g.connect(inputBus);
      activeSignalNodes.push(g);
      for (const f of [220.0, 329.63, 554.37]) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        o.connect(g);
        o.start();
        activeSignalNodes.push(o);
      }
      return;
    }

    if (kind === 'noise') {
      if (activeSignalNodes.length > 0) {
        stopTestSignals();
        return;
      }
      const src = ctx.createBufferSource();
      src.buffer = drumRack.ensureDrumNoiseBuffer(ctx);
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0.22;
      src.connect(g);
      g.connect(inputBus);
      src.start();
      activeSignalNodes.push(src, g);
    }
  }

  function unlockOnGesture() {
    if (ctx && ctx.state !== 'running') {
      unlockAudioContextSync(ctx);
    }
  }

  return {
    isReady: () => audioReady,
    getAudioContext: () => ctx,
    ensureStarted,
    unlockOnGesture,
    attachExternalInsertNode,
    detachExternalInsertNode,
    setExternalParam,
    postMaster,
    syncMixBuses,
    syncSynthFilter,
    addSlot,
    loadRawWasmSlot,
    removeSlot,
    clearSlots,
    reorderSlots,
    postSlotParam,
    postSlotBypass,
    postSlotBpm,
    resetAllAudio,
    loadSampleUrl,
    decodeLocalFile,
    playSample,
    pauseSample,
    scrubSample,
    setSampleLoop,
    startSynthSequencer,
    stopSynthSequencer,
    resetSynthPatternPhase,
    startDrumSequencer,
    stopDrumSequencer,
    resetDrumPatternPhase,
    triggerSynthNote,
    triggerDrumPad,
    startMic,
    stopMic,
    triggerTestSignal,
  };
}
