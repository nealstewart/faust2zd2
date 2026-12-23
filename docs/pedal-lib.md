# `pedal.lib` Reference

[effects/pedal.lib](../effects/pedal.lib) is the shared Faust DSP helper library for Zoom MS Plus pedals (`44.1 kHz`). Import it alongside `stdfaust.lib`:

```faust
import("stdfaust.lib");
import("pedal.lib");
```

All `41` definitions in [effects/pedal.lib](../effects/pedal.lib) use only standard Faust primitives so `.dsp` files remain portable across desktop Faust and browser Studio. During C674x builds, [faust_bridge.py](../faust2zd2/faust_bridge.py) shadows `effects/pedal.lib` with [faust2zd2/lib_c674x/pedal.lib](../faust2zd2/lib_c674x/pedal.lib) to lower Q31 LFOs into Loop 1 and bind pedal runtime hooks (BPM, footswitch/bypass state).

> [!TIP]
> **How `pedal.lib` enables automatic aliasing checks (`faust2zd2 check aliasing`)**
> `check aliasing` compiles each `.dsp` at `1x` (`44.1 kHz`), `2x` (`88.2 kHz` for `SR_DRIFT`), and `8x` (`352.8 kHz` for the oversampled chirp reference) using a test-time shadow of `pedal.lib` ([tools/check_aliasing.py](../tools/check_aliasing.py)):
> - **Time helpers (`pd_ms2samp`, `pd_bpm_ms`, `pd_time_sync_ms`, `pd_time_sync32_ms`, `pd_lfo_sync_hz`)**: Convert milliseconds and tempo subdivisions through `ma.SR` rather than hardcoded `44.1 kHz` sample counts, keeping delay times and LFO rates invariant across `1x`, `2x`, and `8x` so effects pass `SR_DRIFT` and align with the `8x` reference.
> - **Delay & reverb buffers (`pd_delay`, `pd_fdelay*`, `pd_freeverb`)**: The test shadow automatically widens `4096`-sample buffers to `65536` and scales `pd_freeverb` comb/allpass taps by `ma.SR / 44100.0` so `8x` reference runs never overflow.
> - **Fixed-rate helpers (`pd_bbd_attack_st`, `pd_fsw_active`)**: The test shadow converts `pd_bbd_attack_st`'s `44.1 kHz` EMA coefficients to `ma.SR`-scaled form and periodically stomps `pd_fsw_active` so momentary loopers capture live chirp audio automatically.

See also [docs/writing-effects.md](writing-effects.md) and [docs/optimizations.md](optimizations.md).

---

## 1. Fast 1-Pole Filters, Decimation & Envelope Shaping

| Function | Signature | Use Instead Of | Description |
|---|---|---|---|
| `pd_sr_exempt` | `pd_sr_exempt(x)` | N/A | Zero-cost identity (`x`) at runtime; shadowed by `faust2zd2 check sr` to mark an intentionally host-sample-rate constant (such as fixed 4:1 `pd_decim4_butter` coefficients) as `EXEMPT_TAINTED`. |
| `pd_ema` | `pd_ema(a, x)` | `si.smooth(1 - a)` / custom 1-pole feedback | 1-pole EMA filter with direct coefficient `a` in `(0, 1)`: `y[n] = a * x[n] + (1 - a) * y[n-1]`. Prefer `pd_ema_hz` / `pd_ema_ms` for sample-rate-invariant cutoffs and time constants. |
| `pd_ema_hz` | `pd_ema_hz(fc, x)` | Hardcoded `pd_ema(0.0113, x)` | Sample-rate-invariant 1-pole EMA low-pass at cutoff `fc` Hz (`1 - exp(-2*pi*fc/ma.SR)`). Folds to a compile-time constant on C674x when `fc` is constant. |
| `pd_ema_ms` | `pd_ema_ms(tau_ms, x)` | Hardcoded `pd_ema(0.005, x)` | Sample-rate-invariant 1-pole EMA smoother with time constant `tau_ms` ms (`1 - exp(-1000/(tau_ms*ma.SR))`). Folds to a compile-time constant on C674x when `tau_ms` is constant. |
| `pd_allpass1` | `pd_allpass1(g, x)` | Manual 1st-order all-pass feedback | 1st-order all-pass phase disperser (`fi.tf1(g, 1.0, g, x)`). |
| `pd_decim4_butter` | `pd_decim4_butter(c0, c1, c2, c3)` | `fi.lowpass` / FIR decimation chains | 4x-oversampled (`176.4 kHz -> 44.1 kHz`) 4-pole `14.5 kHz` Butterworth TPT decimation filter. Takes 4 sub-samples per frame; 0 divisions, 0 transcendentals, 4 state floats/channel. |
| `pd_bbd_attack_st` | `pd_bbd_attack_st(amt, xL, xR)` | `an.amp_follower_ud` + separate transient shaper | Stereo BBD-style transient softener (NE570 compander transient clamp + 1st-order all-pass smear) for delay wet sends. `amt` in `[0, 1]` (`0` = unity pass-through); 4 floats total state, zero divisions. |

---

## 2. Saturators & Quantizers (`-18 dBFS` Pedal Bus)

| Function | Signature | Use Instead Of | Description |
|---|---|---|---|
| `pd_soft_clip` | `pd_soft_clip(x)` | `ma.tanh` / `ef.cubicnl` | $C^1$-continuous cubic soft clipper on `[-1.5, +1.5] -> [-1.0, +1.0]` (`x - (4/27) * x^3`, unity slope at `0`, zero slope at `±1.5`). |
| `pd_soft_clip_adaa` | `pd_soft_clip_adaa(x)` | `aa.cubic1` / `ma.tanh` | Division-free, branchless 1st-order ADAA cubic soft clipper on `[-1.5, +1.5] -> [-1.0, +1.0]`. 4 B state/channel. |
| `pd_quant12` | `pd_quant12(s)` | `floor(s * 2048) / 2048` | 12-bit signed PCM rack DAC quantizer (`-2048..+2048` steps, Boss SE-50 style). |
| `pd_sat16` | `pd_sat16(x)` | `floor(ma.tanh(x) * 16384) / 16384` | 16-bit signed fixed-point accumulator saturator (Sony PS1 SPU style, `pd_soft_clip` + 14-bit fractional truncation). |

---

## 3. Grain Windowing

| Function | Signature | Use Instead Of | Description |
|---|---|---|---|
| `pd_tukey20` | `pd_tukey20(p)` | Branching `ba.if` / `sin`-based grain windows | Branchless 20% smoothstep Tukey grain crossfade window on normalized phase `p` in `[0, 1)`: fade-in `[0.00, 0.20)`, `1.0` on `[0.20, 0.50)`, fade-out `[0.50, 0.70)`, `0.0` on `[0.70, 1.00)`. |

---

## 4. SDRAM Delay Line Helpers (`4096`-Sample Ring Buffer)

Wrappers around `de.delay` / `de.fdelay*` pre-sized to a `4096`-float (`~92.9 ms` at `44.1 kHz`) power-of-two ring buffer in external SDRAM (`instance[3]`). Multiple taps on the same input signal `x` share one SDRAM ring buffer per channel with a `+16`-float (`+64 B`) L1D cache-set skew stride.

| Function | Signature | Use Instead Of | Interpolation & Typical Use |
|---|---|---|---|
| `pd_delay` | `pd_delay(d, x)` | `de.delay(N, d, x)` (non-power-of-two or ad-hoc sizes) | 1-tap integer delay (`de.delay(4096, d, x)`). Use for fixed comb/reverb taps or static pre-delays. |
| `pd_fdelay` | `pd_fdelay(d, x)` | `de.fdelay(N, d, x)` | Alias for `de.fdelay(4096, d, x)` (fractional delay). |
| `pd_fdelay1` | `pd_fdelay1(d, x)` | `de.fdelay1(N, d, x)` / `de.fdelay3` on multi-tap pitch | 2-point linear Lagrange (`de.fdelay1`). Use for multi-grain pitch shifters or vintage digital rack emulations. |
| `pd_fdelay2` | `pd_fdelay2(d, x)` | `de.fdelay2(N, d, x)` | 3-point quadratic Lagrange (`de.fdelay2`). |
| `pd_fdelay3` | `pd_fdelay3(d, x)` | `de.fdelay3(N, d, x)` / `de.fdelay4` | 4-point cubic Lagrange (`de.fdelay3`). Use for 1–2 swept chorus or through-zero flanger taps. |

---

## 5. Pedal Runtime Hooks & Tempo Sync

In standard desktop Faust these evaluate to safe constants (`1.0` or `120.0`). In C674x builds (`lib_c674x/pedal.lib`), the runtime hooks map to internal `hslider("__pd_*__", ...)` signals wired by the emitter to Zoom OS state.

| Function | Signature | Use Instead Of | Description |
|---|---|---|---|
| `pd_fsw_active` | `pd_fsw_active` | Hardcoded active flag / manual bypass slider | `1.0` when effect is active (`fade >= 0.05f`), `0.0` during bypass/trails. |
| `pd_is_unlatch` | `pd_is_unlatch` | Separate latch/momentary `nentry` | Trailing `ON/OFF` footswitch mode: `0.0` = `LATCH`, `1.0` = `UNLATCH` (momentary). |
| `pd_bpm` | `pd_bpm` | Hardcoded `120.0` BPM / manual BPM slider | Live pedal global BPM (`30..300`, default `120.0`), populated from hardware Tap Tempo (`ctx[34]`) or the Auditioner BPM toolbar. |
| `pd_bpm_ms` | `pd_bpm_ms(beats, max_ms)` | Manual `(60000.0 / bpm) * beats` | Converts a beat multiplier (`0.25` = 1/16, `0.5` = 1/8, `0.75` = 1/8., `1.0` = 1/4, `1.5` = 1/4.) to milliseconds using `pd_bpm`, clamped to `max_ms`. |
| `pd_time_sync_ms` | `pd_time_sync_ms(raw_click, min_ms, max_ms, bpm)` | Separate Time + Note-Division knobs / nested `ba.if` | Single-knob Zoom-style Time (`[time_sync:min_ms..max_ms]`): lower clicks give `min_ms..max_ms`, upper 7 clicks give `1/16`, `1/8T`, `1/8`, `1/4T`, `1/8.`, `1/4`, `1/4.` synced to `bpm`. |
| `pd_time_sync32_ms` | `pd_time_sync32_ms(raw_click, min_ms, max_ms, bpm)` | Separate Time + 1/32 Note-Division knobs | Extended Time (`[time_sync:min_ms..max_ms:1/32]`): same as `pd_time_sync_ms` with `1/32` prepended (8 note subdivisions). |
| `pd_lfo_sync_hz` | `pd_lfo_sync_hz(raw_click, min_hz, max_hz, step_hz, bpm)` | Separate Rate + Sync-Division knobs | Single-knob Zoom-style LFO Rate (`[lfo_sync:min_hz..max_hz]`): lower clicks give free-running Hz, upper 10 clicks give BPM-synced subdivisions (`1/32` through `1/2`). On C674x (`lib_c674x/pedal.lib`), passes `raw_click` straight through because the pedal OS supplies the Q31 increment directly via `icoef[]` and `ctx[9..10]`. |

---

## 6. Q31 LFO Helpers (Hoisted to Loop 1 on C674x)

In standard Faust (`effects/pedal.lib`), these expand to `os.*` / `ba.latch`. In C674x builds (`lib_c674x/pedal.lib`), they emit `__sh_lfo_*` marker calls that [c_backend.py](../faust2zd2/postprocess/c_backend.py) and [emitter.py](../faust2zd2/postprocess/emitter.py) hoist into the `16`-sample **Q31 Loop 1** pre-pass with zero wavetable SDRAM, automatic phase-accumulator sharing for identical rate signals, and hardware `ctx[9..10]` rate-ramp streaming when driven by an `lfo_sync` knob.

> [!NOTE]
> Rate and phase arguments to `pd_osc*` / `pd_lf_*` must be control-rate (sliders, constants, or envelope followers), not raw audio-rate signals.

| Function | Signature | Use Instead Of | Output Range & Waveform |
|---|---|---|---|
| `pd_lf_sawpos` | `pd_lf_sawpos(f)` | `os.lf_sawpos(f)` / `os.phasor(1.0, f)` | `[0, 1)` upward ramp / phasor at `f` Hz. |
| `pd_lf_sawpos_phase` | `pd_lf_sawpos_phase(f, p)` | `os.lf_sawpos_phase(f, p)` | `[0, 1)` upward ramp with normalized phase offset `p` in `[0, 1)`. |
| `pd_lf_saw` | `pd_lf_saw(f)` | `os.lf_saw(f)` | `[-1, +1)` bipolar sawtooth at `f` Hz. |
| `pd_lf_trianglepos` | `pd_lf_trianglepos(f)` | `os.lf_trianglepos(f)` | `[0, 1]` unipolar triangle wave at `f` Hz. |
| `pd_lf_triangle` | `pd_lf_triangle(f)` | `os.lf_triangle(f)` | `[-1, +1]` bipolar triangle wave at `f` Hz. |
| `pd_lf_squarewavepos` | `pd_lf_squarewavepos(f)` | `os.lf_squarewavepos(f)` | `{0, 1}` unipolar square wave at `f` Hz. |
| `pd_lf_squarewave` | `pd_lf_squarewave(f)` | `os.lf_squarewave(f)` | `{-1, +1}` bipolar square wave at `f` Hz. |
| `pd_osc` | `pd_osc(f)` | `os.osc(f)` / `os.oscsin(f)` | `[-1, +1]` wavetable-free sine LFO at `f` Hz (parabolic approximation in Loop 1). |
| `pd_osccos` | `pd_osccos(f)` | `os.osccos(f)` | `[-1, +1]` cosine LFO at `f` Hz (shares phase accumulator with `pd_osc(f)`). |
| `pd_oscp` | `pd_oscp(f, p)` | `os.oscp(f, p)` | `[-1, +1]` sine LFO at `f` Hz with phase offset `p` in radians. |
| `pd_quadosc` | `pd_quadosc(f)` | `os.quadosc(f)` / `(os.osc(f), os.osccos(f))` | 2-channel quadrature pair `(sin, cos)` sharing one phase accumulator. |
| `pd_triosc` | `pd_triosc(f)` | 3 separate `os.oscp(f, ...)` calls | 3-channel 120° phase-offset sine trio (`0`, `2π/3`, `4π/3`), e.g. Solina/ensemble chorus. |
| `pd_osc_spread` | `pd_osc_spread(f, spread)` | 2 separate `os.oscp` calls for stereo LFO spread | 2-channel stereo sine pair `(sin(ph), sin(ph + spread * π))`. |
| `pd_quad4` | `pd_quad4(f)` | 4 separate `os.oscp` calls | 4-channel 90° quadrature set `(s, c, -s, -c)`. |
| `pd_lf_sh` | `pd_lf_sh(f)` | `no.noise : ba.latch(os.lf_imptrain(f))` | `[-1, +1]` sample-and-hold stepped random LFO clocked at `f` Hz (LCG PRNG in Loop 1). |

---

## 7. Compatibility Wrappers & Zoom-Sized Reverb

| Function | Signature | Use Instead Of | Description |
|---|---|---|---|
| `pd_ms2samp` | `pd_ms2samp(ms)` | `ba.ms2samp(ms)` / hardcoded `ms * 44.1` | Converts milliseconds to samples (`ms * 0.001 * ma.SR`). |
| `pd_svf_lp` | `pd_svf_lp(fc, q, x)` | `fi.svf.lp(fc, q, x)` (compat shorthand) | State-variable low-pass filter wrapper (`fi.svf.lp(fc, q, x)`). |
| `pd_svf_hp` | `pd_svf_hp(fc, q, x)` | `fi.svf.hp(fc, q, x)` (compat shorthand) | State-variable high-pass filter wrapper (`fi.svf.hp(fc, q, x)`). |
| `pd_svf_peak` | `pd_svf_peak(fc, q, x)` | `fi.svf.peak(fc, q, x)` (compat shorthand) | State-variable peaking filter wrapper (`fi.svf.peak(fc, q, x)`). |
| `pd_freeverb` | `pd_freeverb(room, damp, width, l, r)` | `re.stereo_freeverb` / `re.mono_freeverb` (blocked) | Zoom-budget stereo Schroeder/Freeverb tank (`room` in `[0, 1]`, `damp` in `[0, 1]`, `width` reserved). Fits within the `529 KB` SDRAM and C674x DSP limits. |
