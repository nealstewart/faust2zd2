/**
 * Fine-Grained Signals Store for the Faust Allowlist & `pedal.lib` Reference Page (`createReferenceStore`).
 */

import { computed, effectScope, readonly, signal } from '../../js/core/signals.js';

export const PEDAL_LIB_ROWS = Object.freeze([
  // 1. Fast 1-Pole Filters, Decimation & Envelope Shaping
  { category: 'Filters & Decimation', fn: 'pd_ema(a, x)', insteadOf: 'si.smooth(1 - a) / custom 1-pole', notes: '1-pole EMA filter with direct coefficient `a` in (0, 1).' },
  { category: 'Filters & Decimation', fn: 'pd_allpass1(g, x)', insteadOf: 'Manual 1st-order all-pass feedback', notes: '1st-order all-pass phase disperser (`fi.tf1(g, 1.0, g, x)`).' },
  { category: 'Filters & Decimation', fn: 'pd_decim4_butter(c0, c1, c2, c3)', insteadOf: 'fi.lowpass / FIR decimation chains', notes: '4x-oversampled (176.4 -> 44.1 kHz) 4-pole 14.5 kHz Butterworth TPT decimation filter; 0 divisions, 4 floats/ch.' },
  { category: 'Filters & Decimation', fn: 'pd_bbd_attack_st(amt, xL, xR)', insteadOf: 'an.amp_follower_ud + separate transient shaper', notes: 'Stereo BBD transient softener; auto-scaled to `ma.SR` during `check aliasing`.' },

  // 2. Saturators & Quantizers
  { category: 'Saturators & Quantizers', fn: 'pd_soft_clip(x)', insteadOf: 'ma.tanh / ef.cubicnl', notes: 'C1 cubic soft clipper on [-1.5, +1.5] -> [-1.0, +1.0], calibrated for 0.25 RMS pedal bus.' },
  { category: 'Saturators & Quantizers', fn: 'pd_soft_clip_adaa(x)', insteadOf: 'aa.cubic1 / ma.tanh', notes: 'Division-free, branchless 1st-order ADAA cubic soft clipper (4 B state/ch).' },
  { category: 'Saturators & Quantizers', fn: 'pd_quant12(s)', insteadOf: 'floor(s * 2048) / 2048', notes: '12-bit signed PCM rack DAC quantizer (-2048..+2048 steps, Boss SE-50 style).' },
  { category: 'Saturators & Quantizers', fn: 'pd_sat16(x)', insteadOf: 'floor(ma.tanh(x) * 16384) / 16384', notes: '16-bit signed fixed-point accumulator saturator (Sony PS1 SPU style).' },

  // 3. Grain Windowing
  { category: 'Grain Windowing', fn: 'pd_tukey20(p)', insteadOf: 'Branching ba.if / sin grain windows', notes: 'Branchless 20% smoothstep Tukey grain crossfade window on normalized phase `p` in [0, 1).' },

  // 4. SDRAM Delay Line Helpers
  { category: 'SDRAM Delays', fn: 'pd_delay(d, x)', insteadOf: 'de.delay(N, d, x)', notes: '1-tap integer 4096-sample SDRAM ring buffer; auto-widened to 65536 in `check aliasing`.' },
  { category: 'SDRAM Delays', fn: 'pd_fdelay(d, x)', insteadOf: 'de.fdelay(N, d, x)', notes: 'Fractional 4096-sample SDRAM ring buffer with shared-signal L1D cache skew.' },
  { category: 'SDRAM Delays', fn: 'pd_fdelay1(d, x)', insteadOf: 'de.fdelay1(N, d, x) / de.fdelay3 on multi-tap pitch', notes: '2-point linear Lagrange 4096-sample SDRAM delay.' },
  { category: 'SDRAM Delays', fn: 'pd_fdelay2(d, x)', insteadOf: 'de.fdelay2(N, d, x)', notes: '3-point quadratic Lagrange 4096-sample SDRAM delay.' },
  { category: 'SDRAM Delays', fn: 'pd_fdelay3(d, x)', insteadOf: 'de.fdelay3(N, d, x) / de.fdelay4', notes: '4-point cubic Lagrange 4096-sample SDRAM delay for swept chorus/flanger taps.' },

  // 5. Pedal Runtime Hooks & Tempo Sync
  { category: 'Pedal Runtime & Sync', fn: 'pd_fsw_active', insteadOf: 'Hardcoded active flag / manual bypass slider', notes: '1.0 when active, 0.0 during bypass/trails; auto-stomped in `check aliasing` for loopers.' },
  { category: 'Pedal Runtime & Sync', fn: 'pd_is_unlatch', insteadOf: 'Separate latch/momentary nentry', notes: 'Trailing ON/OFF footswitch mode: 0.0 = LATCH, 1.0 = UNLATCH (momentary).' },
  { category: 'Pedal Runtime & Sync', fn: 'pd_bpm', insteadOf: 'Hardcoded 120.0 BPM / manual BPM slider', notes: 'Live pedal global BPM (30..300) from hardware Tap Tempo or Auditioner toolbar.' },
  { category: 'Pedal Runtime & Sync', fn: 'pd_bpm_ms(beats, max_ms)', insteadOf: 'Manual (60000.0 / bpm) * beats', notes: 'Converts beat multiplier to ms using `pd_bpm`, clamped to `max_ms`.' },
  { category: 'Pedal Runtime & Sync', fn: 'pd_time_sync_ms(raw_click, min_ms, max_ms, bpm)', insteadOf: 'Separate Time + Note-Division knobs', notes: 'Single-knob Zoom-style Time (`[time_sync:min_ms..max_ms]`): ms + 7 note subdivisions.' },
  { category: 'Pedal Runtime & Sync', fn: 'pd_time_sync32_ms(raw_click, min_ms, max_ms, bpm)', insteadOf: 'Separate Time + 1/32 Note-Division knobs', notes: 'Extended Time (`[time_sync:min_ms..max_ms:1/32]`): ms + 8 note subdivisions.' },
  { category: 'Pedal Runtime & Sync', fn: 'pd_lfo_sync_hz(raw_click, min_hz, max_hz, step_hz, bpm)', insteadOf: 'Separate Rate + Sync-Division knobs', notes: 'Single-knob LFO Rate (`[lfo_sync:min_hz..max_hz]`); passes Q31 increment directly on C674x.' },

  // 6. Q31 LFO Helpers (Hoisted to Loop 1 on C674x)
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_lf_sawpos(f)', insteadOf: 'os.lf_sawpos(f) / os.phasor(1.0, f)', notes: '[0, 1) upward ramp / phasor hoisted into Q31 Loop 1 on C674x.' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_lf_sawpos_phase(f, p)', insteadOf: 'os.lf_sawpos_phase(f, p)', notes: '[0, 1) upward ramp with normalized phase offset `p` in [0, 1) (Loop 1).' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_lf_saw(f)', insteadOf: 'os.lf_saw(f)', notes: '[-1, +1) bipolar sawtooth LFO (Loop 1).' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_lf_trianglepos(f)', insteadOf: 'os.lf_trianglepos(f)', notes: '[0, 1] unipolar triangle LFO (Loop 1).' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_lf_triangle(f)', insteadOf: 'os.lf_triangle(f)', notes: '[-1, +1] bipolar triangle LFO (Loop 1).' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_lf_squarewavepos(f)', insteadOf: 'os.lf_squarewavepos(f)', notes: '{0, 1} unipolar square wave LFO (Loop 1).' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_lf_squarewave(f)', insteadOf: 'os.lf_squarewave(f)', notes: '{-1, +1} bipolar square wave LFO (Loop 1).' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_osc(f)', insteadOf: 'os.osc(f) / os.oscsin(f)', notes: '[-1, +1] wavetable-free sine LFO (0 KB SDRAM, Q31 Loop 1).' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_osccos(f)', insteadOf: 'os.osccos(f)', notes: '[-1, +1] cosine LFO sharing phase accumulator with `pd_osc(f)` (Loop 1).' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_oscp(f, p)', insteadOf: 'os.oscp(f, p)', notes: '[-1, +1] sine LFO with phase offset `p` in radians (Loop 1).' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_quadosc(f)', insteadOf: 'os.quadosc(f)', notes: '2-channel quadrature pair `(sin, cos)` sharing one Q31 phase accumulator.' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_triosc(f)', insteadOf: '3 separate os.oscp(f, ...) calls', notes: '3-channel 120° phase-offset sine trio (Solina/ensemble chorus).' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_osc_spread(f, spread)', insteadOf: '2 separate os.oscp calls', notes: '2-channel stereo sine pair `(sin(ph), sin(ph + spread * pi))`.' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_quad4(f)', insteadOf: '4 separate os.oscp calls', notes: '4-channel 90° quadrature set `(s, c, -s, -c)`.' },
  { category: 'Q31 LFOs (Loop 1)', fn: 'pd_lf_sh(f)', insteadOf: 'no.noise : ba.latch(os.lf_imptrain(f))', notes: '[-1, +1] sample-and-hold stepped random LFO (LCG PRNG in Loop 1).' },

  // 7. Compatibility Wrappers & Zoom-Sized Reverb
  { category: 'Compat & Reverb', fn: 'pd_ms2samp(ms)', insteadOf: 'ba.ms2samp(ms) / hardcoded ms * 44.1', notes: 'Converts ms to samples via `ma.SR` (keeps `check aliasing` 1x/2x/8x SR-invariant).' },
  { category: 'Compat & Reverb', fn: 'pd_svf_lp(fc, q, x)', insteadOf: 'fi.svf.lp(fc, q, x)', notes: 'State-variable low-pass filter wrapper.' },
  { category: 'Compat & Reverb', fn: 'pd_svf_hp(fc, q, x)', insteadOf: 'fi.svf.hp(fc, q, x)', notes: 'State-variable high-pass filter wrapper.' },
  { category: 'Compat & Reverb', fn: 'pd_svf_peak(fc, q, x)', insteadOf: 'fi.svf.peak(fc, q, x)', notes: 'State-variable peaking filter wrapper.' },
  { category: 'Compat & Reverb', fn: 'pd_freeverb(room, damp, width, l, r)', insteadOf: 're.stereo_freeverb / re.mono_freeverb', notes: 'Zoom-budget stereo reverb tank (<529 KB SDRAM); auto-scaled in `check aliasing`.' },
]);

export const ALLOWED_ROWS = Object.freeze([
  { fn: 'pd_osc, pd_osccos, pd_oscp, pd_quadosc, pd_triosc, pd_osc_spread, pd_quad4, pd_lf_saw*, pd_lf_triangle*, pd_lf_squarewave*, pd_lf_sh', status: 'Verified', notes: 'Q31 LFOs hoisted into Loop 1 on C674x (`0 KB` SDRAM, shared phase accumulators, `ctx[9..10]` tempo ramp on `lfo_sync`).' },
  { fn: 'pd_bpm, pd_bpm_ms, pd_time_sync_ms, pd_time_sync32_ms, pd_lfo_sync_hz, pd_fsw_active, pd_is_unlatch', status: 'Verified', notes: 'Live pedal BPM, single-knob ms/note sync, and trailing-bypass / momentary footswitch hooks.' },
  { fn: 'pd_delay, pd_fdelay, pd_fdelay1..3, pd_freeverb', status: 'Verified', notes: 'Pre-sized 4096-sample SDRAM ring buffers (with L1D skew) and Zoom-budget stereo reverb; auto-widened/scaled in `check aliasing`.' },
  { fn: 'pd_ema, pd_allpass1, pd_decim4_butter, pd_bbd_attack_st, pd_soft_clip, pd_soft_clip_adaa, pd_quant12, pd_sat16, pd_tukey20, pd_ms2samp, pd_svf_*', status: 'Verified', notes: 'Division-free, bus-calibrated (`0.25 RMS`) filters, 4x Butterworth decimation, ADAA saturation, and `ma.SR`-safe time helpers.' },
  { fn: 'ro.cross, ro.hadamard, ro.interleave, ro.butterfly', status: 'Allowed', notes: 'Pure routing, `16 B` state, `~2` dspload (of 270).' },
  { fn: 'sp.panner, sp.stereoize, sp.spat', status: 'Allowed', notes: 'Stereo panning/width, `16 B` state, `~2` dspload (of 270).' },
  { fn: 'en.ar, en.asr, en.adsr, en.smoothEnvelope, en.dx7envelope', status: 'Allowed', notes: 'Envelopes, `24–48 B` state, `~2.9–6.6` dspload (of 270).' },
  { fn: 'co.compressor_mono, co.compressor_stereo, co.limiter_1176_R4_mono, co.limiter_1176_R4_stereo', status: 'Allowed', notes: '`40–56 B` state; `compressor_mono` stereo is `~26.5` dspload (of 270) (use `*_stereo` to save DSP).' },
  { fn: 'ef.cubicnl_nodc, ef.gate_stereo, ef.speakerbp, ef.stereo_width, ef.dryWetMixer, ef.echo, ef.transpose, ef.softclipQuadratic, ef.wavefold', status: 'Allowed', notes: '`dspload=2.0–7.23`; keep `ef.echo(maxDuration, ...)` under `~1.0 s` (`< 529 KB` SDRAM).' },
  { fn: 're.dattorro_rev, re.jcrev', status: 'Allowed', notes: 'Dattorro plate (`dspload=8.52`) and JCRev (`dspload=8.5`) pass all 6 checks.' },
  { fn: 've.moog_vcf, ve.moogLadder, ve.korg35LPF, ve.oberheimLPF, ve.crybaby, ve.autowah, ve.wah4', status: 'Allowed', notes: 'Virtual-analog filters & wahs (`dspload=2.43–13.05`).' },
  { fn: 'aa.clip', status: 'Allowed', notes: 'Antialiased hard clip (`aa.*`).' },
  { fn: 'an.amp_follower_ud', status: 'Allowed', notes: 'Envelope follower (`an.*`).' },
  { fn: 'ba.if, ba.db2linear, ba.latch, ba.pulse, ba.semi2ratio, ba.sec2samp', status: 'Allowed', notes: 'Basic utilities (`ba.*`). Use `pd_ms2samp` for ms.' },
  { fn: 'de.delay, de.fdelay, de.fdelay1, de.fdelay2, de.fdelay3', status: 'Allowed', notes: 'Use power-of-two buffer sizes (`1024`, `2048`, `4096`) to avoid `%` (`CALLP`).' },
  { fn: 'fi.lowpass, fi.highpass, fi.dcblocker, fi.allpass_comb, fi.tf1, fi.svf.*', status: 'Allowed', notes: 'Standard IIR/FIR/SVF filters (`fi.*`).' },
  { fn: 'ma.SR, ma.tanh, ma.frac, ma.PI', status: 'Allowed', notes: 'Math constants & `rewriter.py`-inlined functions (`ma.*`).' },
  { fn: 'no.noise, no.pink_noise, no.lfnoise', status: 'Allowed', notes: 'Noise generators (`no.*`).' },
  { fn: 'os.phasor, os.osc, os.osccos', status: 'Allowed', notes: 'Stay in the main float loop (`os.osc`/`os.osccos` auto-rewritten wavetable-free). Prefer `pd_osc*` / `pd_lf_*` for Q31 Loop 1.' },
  { fn: 'si.smoo, si.smooth', status: 'Allowed', notes: 'Parameter smoothing (`si.*`).' },
]);

export const BLOCKED_ROWS = Object.freeze([
  { fn: 're.stereo_freeverb, re.mono_freeverb, re.zita_rev1_stereo, re.jpverb, re.satrev, re.kb_rom_rev1', status: 'Hard Limit', notes: 'Exceeds `188 B` `instance[2]` / `529,200 B` SDRAM caps or uses static globals. Use re.dattorro_rev, re.jcrev, or pd_freeverb.' },
  { fn: 'hbargraph(...), vbargraph(...)', status: 'Blocked', notes: 'Zoom MS Plus hardware has no output meter/bargraph channel. Caught transitively via `faust -e`.' },
  { fn: 'co.RMS_FBFFcompressor_N_chan / meter-taking co.*', status: 'Unsupported', notes: 'Requires `hbargraph` meter output or invalid signature.' },
  { fn: 'ffunction, fvariable, fconstant', status: 'Blocked', notes: 'Disallowed in `.dsp` files and serverless Studio; `ffunction` is allowed only in a co-located `helpers.lib` + `helpers.h` for native `zoom-faust-fx build`.' },
  { fn: 'import("...") other than stdfaust.lib / pedal.lib / local helpers.lib', status: 'Blocked', notes: 'Arbitrary external libraries are disallowed.' },
  { fn: 'pm.* (physmodels.lib)', status: 'Blocked', notes: 'Physical-modeling instrument waveguides/tables (pm.guitar_ui_MIDI, pm.marimba fail cl6x), not stereo audio-in pedal effects.' },
  { fn: 'ho.* (hoa.lib)', status: 'Blocked', notes: 'High-order Ambisonics (2*N+1 surround buses) for multi-speaker spatial arrays; Zoom MS Plus is strictly stereo I/O.' },
  { fn: 'sy.* (synths.lib)', status: 'Blocked', notes: 'Gate/pitch-driven synth & drum generators (kick, clap, dubDub), not audio-in effects (standalone synth voices can be built with os.*, en.*, and fi.*).' },
  { fn: 'dx.* (dx7.lib)', status: 'Blocked', notes: 'Full 32-algorithm 6-op DX7 FM synthesizer; built for MIDI keyboard synthesis and far too heavy for a pedal slot.' },
  { fn: 'wd.* (wdmodels.lib)', status: 'Blocked', notes: 'Wave Digital Filter circuit trees; anything beyond a tiny stage expands into deeply coupled expressions that blow C674x register limits / cl6x (e.g. ve.klonCentaur fails cl6x).' },
  { fn: 'wa.* (webaudio.lib)', status: 'Blocked', notes: 'W3C Web Audio BiquadFilterNode compatibility port; redundant on hardware since fi.* (filters.lib) already covers all standard biquad/SVF/EQ needs.' },
  { fn: 've.klonCentaur (and untested ve.*)', status: 'Blocked', notes: 'Fails `cl6x` (uses `wd.*` Wave Digital Filters). Use `ve.moog_vcf`, `ve.korg35LPF`, `ve.crybaby`, etc.' },
  { fn: 'ef.echo2s .. ef.echo43s', status: 'Hard Limit', notes: 'Exceeds `529,200 B` SDRAM cap (use `ef.echo(0.5, ...)` or `pd_delay`).' },
  { fn: 'Non-power-of-two de.delay(N, ...)', status: 'Unsafe', notes: 'Emits integer `%` (`CALLP __c6xabi_remi`), rejected by `REPORT.md`.' },
  { fn: 'State > 188 B (instance[2]) or SDRAM > 529,200 B (instance[3])', status: 'Hard Limit', notes: 'Rejected by `c_backend.py` / `emitter.py`.' },
  { fn: 'Heavy chained filters/delays spilling B14', status: 'Hard Limit', notes: 'Exceeding 31 C674x registers causes `cl6x` to use `B14`, rejected by `REPORT.md`.' },
  { fn: '0 params or > 10 params', status: 'Hard Limit', notes: 'Cleanroom `.ZD2` scaffold requires 1–10 UI controls (`hslider`, `vslider`, `nentry`, `checkbox`, `button`).' },
]);

const matchesRow = (row, q) =>
  !q ||
  row.fn.toLowerCase().includes(q) ||
  (row.status && row.status.toLowerCase().includes(q)) ||
  (row.category && row.category.toLowerCase().includes(q)) ||
  (row.insteadOf && row.insteadOf.toLowerCase().includes(q)) ||
  row.notes.toLowerCase().includes(q);

export function createReferenceStore(initial = {}) {
  const scope = effectScope();
  const query = signal(String(initial.query ?? ''));
  const normalizedQuery = computed(() => query.value.trim().toLowerCase());

  const pedalLib = computed(() => {
    const q = normalizedQuery.value;
    return PEDAL_LIB_ROWS.filter((r) => matchesRow(r, q));
  });

  const allowed = computed(() => {
    const q = normalizedQuery.value;
    return ALLOWED_ROWS.filter((r) => matchesRow(r, q));
  });

  const blocked = computed(() => {
    const q = normalizedQuery.value;
    return BLOCKED_ROWS.filter((r) => matchesRow(r, q));
  });

  const countLabel = computed(() => {
    const q = normalizedQuery.value;
    if (!q) return 'Showing all';
    const shown = pedalLib.value.length + allowed.value.length + blocked.value.length;
    const total = PEDAL_LIB_ROWS.length + ALLOWED_ROWS.length + BLOCKED_ROWS.length;
    return `${shown} / ${total} shown`;
  });

  return {
    query: readonly(query),
    pedalLib,
    allowed,
    blocked,
    countLabel,
    scope,
    dispose: () => scope.dispose(),

    // ---- Action Methods ----
    setQuery(nextQuery) {
      query.value = String(nextQuery ?? '');
    },
  };
}
