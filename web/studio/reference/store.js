/**
 * Fine-Grained Signals Store for the Faust Allowlist Reference Page (`createReferenceStore`).
 */

import { computed, effectScope, readonly, signal } from '../../js/core/signals.js';

export const ALLOWED_ROWS = Object.freeze([
  { fn: 'pd_freeverb(room, damp, width)', status: 'Allowed', notes: 'Zoom-sized stereo reverb (`dspload=8.86`, SDRAM).' },
  { fn: 'pd_svf_lp / pd_svf_hp / pd_svf_peak', status: 'Allowed', notes: 'Standard SVF filters (`dspload=4.86–5.67`).' },
  { fn: 'pd_osc / pd_osccos', status: 'Allowed', notes: 'Wavetable-free sine/cosine oscillators (`0 KB` SDRAM, `dspload=4.33`).' },
  { fn: 'pd_ms2samp(ms)', status: 'Allowed', notes: 'Milliseconds to samples at `ma.SR` (`44100 Hz`).' },
  { fn: 'pd_delay / pd_fdelay / pd_fdelay1..3', status: 'Verified', notes: '4096-sample SDRAM ring buffers with L1D skew.' },
  { fn: 'pd_ema / pd_allpass1 / pd_soft_clip / pd_quant12 / pd_sat16 / pd_tukey20', status: 'Verified', notes: 'Zoom-calibrated filters, saturators, and grain windows.' },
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
  { fn: 'os.phasor, os.osc, os.osccos', status: 'Allowed', notes: 'Wavetable-free (`os.osc`/`os.osccos` are automatically rewritten to `sin`/`cos` + `os.phasor` for `faust.exe`, `dspload=4.33`).' },
  { fn: 'si.smoo, si.smooth', status: 'Allowed', notes: 'Parameter smoothing (`si.*`).' },
]);

export const BLOCKED_ROWS = Object.freeze([
  { fn: 're.stereo_freeverb, re.mono_freeverb, re.zita_rev1_stereo, re.jpverb, re.satrev, re.kb_rom_rev1', status: 'Hard Limit', notes: 'Exceeds `188 B` `instance[2]` / `529,200 B` SDRAM caps or uses static globals. Use re.dattorro_rev, re.jcrev, or pd_freeverb.' },
  { fn: 'hbargraph(...), vbargraph(...)', status: 'Blocked', notes: 'Zoom MS Plus hardware has no output meter/bargraph channel. Caught transitively via `faust -e`.' },
  { fn: 'co.RMS_FBFFcompressor_N_chan / meter-taking co.*', status: 'Unsupported', notes: 'Requires `hbargraph` meter output or invalid signature.' },
  { fn: 'ffunction, fvariable, fconstant', status: 'Blocked', notes: 'User DSPs cannot inject raw C FFI; non-`<math.h>`/`<stdlib.h>` FFI is rejected transitively.' },
  { fn: 'import("...") other than stdfaust.lib / pedal.lib', status: 'Blocked', notes: 'Arbitrary external libraries are disallowed.' },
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
  row.status.toLowerCase().includes(q) ||
  row.notes.toLowerCase().includes(q);

export function createReferenceStore(initial = {}) {
  const scope = effectScope();
  const query = signal(String(initial.query ?? ''));
  const normalizedQuery = computed(() => query.value.trim().toLowerCase());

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
    const shown = allowed.value.length + blocked.value.length;
    const total = ALLOWED_ROWS.length + BLOCKED_ROWS.length;
    return `${shown} / ${total} shown`;
  });

  return {
    query: readonly(query),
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
