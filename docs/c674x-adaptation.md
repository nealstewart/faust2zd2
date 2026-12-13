# Adapting Faust for TI C674x and Zoom MS Plus

Standard `faust -lang c` assumes a hosted C runtime with `<math.h>`, 64-bit `double` literals, and arbitrary heap memory. Zoom MS Plus pedals run bare-metal TI TMS320C674x DSP binaries with strict ABI rules:

- Zero function calls (`CALLP`) and zero `B14` global-pointer references in the audio function.
- Pure 32-bit `float` execution (no 64-bit `double` promotion and no `.const` relocation loads).
- Fixed hardware memory layout (`instance[1]` coefficients, `instance[2]` fast state, `instance[3]` external SDRAM).

`zoom-faust-fx` adapts Faust's generated C code to this ABI using `tree-sitter-c` rewrites and the cleanroom emitter. See also [docs/static-analysis.md](static-analysis.md) and [docs/optimizations.md](optimizations.md).

---

## 1. Float32 Literal Enforcement (`rewriter.py`)

`enforce_float32_literals` in [rewriter.py](../zoom_faust_fx/postprocess/rewriter.py) adds a trailing `f` to every unsuffixed float literal (`1.0` → `1.0f`, `1e-5` → `1e-5f`).

- **Reason**: C treats unsuffixed float literals as 64-bit `double`. Without `f`, TI `cl6x` promotes expressions to double precision (`MPYSPDP`, `ADDDP`, `DPSP`) and emits `.const` relocation loads through `B14`.
- **Result**: The kernel uses only 32-bit float instructions and emits zero `.const` global loads.

---

## 2. Call-Free Math and Division Rewriting (`rewriter.py`)

`rewrite_c_divisions_and_math` replaces float divisions and `<math.h>` calls with inline `sh_*` C674x intrinsics from `C674X_FAUST_HEADER`:

| Input Construct | Rewrite | Hardware Behavior |
|---|---|---|
| `a / b` (float) | `sh_fdiv(a, b)` | Uses C674x `_rcpsp` and Newton-Raphson instead of `CALLP __c6xabi_divf`. |
| `powf(2.0f, x)` / `expf(x * inv_ln2)` | `sh_exp2f(x)` | Computes an inline base-2 exponential. |
| `sinf`, `cosf`, `tanhf`, `sqrtf`, `expf`, `logf`, `fabsf`, `floorf` | `sh_sinf`, `sh_cosf`, `sh_tanhf`, `sh_sqrtf`, `sh_expf`, `sh_logf`, `sh_fabsf`, `sh_floorf` | Uses inline Padé/parabolic math and `_rsqrsp` with zero `CALL` instructions. |

`CTypeEnv` checks operand types so integer divisions stay unchanged.

---

## 3. Zoom MS Plus Memory Model and ABI (`emitter.py`)

The TI TMS320C674x DSP inside Zoom MS Plus pedals uses a two-tier memory hierarchy: small, fast on-chip SRAM (backed by L1D/L2 cache) and larger, slower external SDRAM. Effects cannot call `malloc` and cannot use static global variables, because the pedal OS loads `.ZD2` modules dynamically without a `B14` data pointer and can run multiple instances of the same effect at once.

Instead, the pedal OS allocates all memory for each slot when an effect loads and passes two pointer tables into the audio callback `SH_AUDIO_FN(void **instance, void **ctx)` on every `16`-sample block (`~0.36 ms` at `44100 Hz`). The `instance` table holds persistent per-slot memory across blocks, and `ctx` holds transient per-block pointers such as the stereo audio buffer (`ctx[1]`) and hardware LFO ramps (`ctx[9..10]`). Scalar filter and envelope state stays in fast on-chip memory (`instance[2]`), while large delay lines move to external SDRAM (`instance[3]`), where each cache miss costs extra stall cycles.

[emitter.py](../zoom_faust_fx/postprocess/emitter.py) maps Faust's `mydsp` struct and `compute()` loop onto these exact slots:

- **Parameters (`instance[1]`)**: Reads smoothed float coefficients (`coef[SH_PARAM_*]`, `coef[SH_COEFF_BYPASS]`) and integer Q31 LFO increments (`icoef[SH_PARAM_*]`).
- **Fast state (`instance[2]`)**: Packs scalar and short-history state into a `<= 188 B` struct with a trailing `SH_STATE_GUARD` integrity word.
- **External SDRAM (`instance[3]`)**: Places power-of-two delay buffers (`de.delay`, `de.fdelay`) into the `<= 529,200 B` SDRAM region with power-of-two bitmask wrapping (`& (N - 1)`) instead of integer `%` (`CALLP __c6xabi_remi`).
- **Native LFO tempo ramp (`ctx[9..10]`)**: Streams the Zoom OS Q31 rate ramp from `ctx[10]` into `*ctx[9]` for `lfo_sync` controls, matching stock MS-70CDR+ modulation effects. (Q31 is a 32-bit fixed-point phase format where one full LFO cycle spans the full 32-bit integer range, so `ph += inc` wraps modulo 2^32 automatically in hardware without branches or modulo instructions.)

---

## 4. Inline C Helpers (`helpers.h` and `helpers.lib`)

When an effect needs hand-tuned C674x code (such as 2x-oversampled ZDF filters), [faust_bridge.py](../zoom_faust_fx/faust_bridge.py) inlines `effects/<slug>/helpers.h` directly into `gen/<slug>.c`:

- Helpers declare `#define SH_EXTRA_STATE_WORDS N` and `sh_extra_state_t` to reserve persistent state inside `instance[2]`.
- Every helper uses `static inline` and `#pragma FUNC_ALWAYS_INLINE(...)` under `#ifdef __TI_COMPILER_VERSION__` so TI `cl6x` emits zero `CALLP` instructions.
- `effects/<slug>/helpers.lib` binds the C macros to Faust via `ffunction(...)` (see [effects/gnaw/helpers.h](../effects/gnaw/helpers.h) and [effects/gnaw/helpers.lib](../effects/gnaw/helpers.lib)).
