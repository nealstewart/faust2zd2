# Compiler Optimizations

`zoom-faust-fx` optimizes Faust's generated C code to fit the Zoom MS Plus DSP budget (`270` units) and fast-state limit (`188 B`). It also restructures the `16`-sample audio loop so TI `cl6x` can software-pipeline (`SPLOOP`) the loop.

## Why Standard Faust C Is Slow on C674x

Standard `faust -lang c` emits generic hosted C99 code. It assumes a C math library (`<math.h>`), runtime sample-rate setup, and ample registers and memory. The TI TMS320C674x inside Zoom MS Plus pedals is a bare-metal in-order VLIW DSP with strict hardware limits:

- **Innermost-loop `SPLOOP` limit**: TI `cl6x` can software-pipeline only the innermost loop. Inner loops, deep branches, or too many live variables prevent `SPLOOP`.
- **Register limits**: The C674x has `64` general-purpose registers (split across sides A and B) and `6` predicate registers. Extra live variables spill to the stack (`LDW`/`STW` on `B15`) inside the `16`-sample loop.
- **Fast-state limit**: Persistent fast state (`instance[2]`) has a hard limit of `188 B` (`47` floats). Unused state slots or runtime constants can exceed this limit.
- **No `<math.h>` calls**: Every float division, `floorf`, `sinf`, or `tanf` becomes an inline multi-cycle sequence. Running these operations 16 times per block uses many VLIW cycles.

Each pass uses the `tree-sitter-c` syntax tree and span-based `apply_edits` engine in [c_ast.py](../zoom_faust_fx/postprocess/c_ast.py). See also [docs/static-analysis.md](static-analysis.md) and [docs/c674x-adaptation.md](c674x-adaptation.md).

---

## 1. Compile-Time Constant Folding at `44100 Hz` (`emitter.py`)

`_fold_inline_consts_44100` in [emitter.py](../zoom_faust_fx/postprocess/emitter.py) computes `fConst*` values (from `fSampleRate = 44100`) at compile time.

- **Faust output**: Faust assumes `fSampleRate` is unknown until runtime (`instanceConstants`). It stores each `fConst*` value in `mydsp` and loads it from memory on every block.
- **C674x problem**: Zoom MS Plus pedals always run at `44100 Hz`. Storing `fConst*` fields uses `instance[2]` fast-state bytes and prevents constant folding.
- **Result**: The pass removes runtime setup math and removes `fConst*` fields from `instance[2]`. TI `cl6x` folds literal constants directly into instructions.

---

## 2. Block-Rate Smoother Hoisting (`rewriter.py`)

`hoist_block_rate_smoothers` in [rewriter.py](../zoom_faust_fx/postprocess/rewriter.py) moves `si.smoo` smoothers and downstream control math out of the `16`-sample loop to block rate.

- **Faust output**: Faust runs each `si.smoo` 1-pole filter inside the sample loop. All downstream filter coefficients (`tan`, `cos`, `sin`), reciprocals, and gain curves then run 16 times per block.
- **C674x problem**: Running inline math sequences 16 times per block uses many VLIW cycles and registers. This causes stack spills and prevents `SPLOOP`.
- **Result**: Smoothers and coefficient math run once per 16-sample block (`~0.36 ms`). The inner loop is smaller and pipelines into `SPLOOP` more often.

---

## 3. `selectn` Lookup-Table Collapse (`rewriter.py`)

`collapse_selectn_luts` replaces constant-value nested ternary trees from Faust `ba.selectn` with compact lookup expressions.

- **Faust output**: Faust compiles `ba.selectn` into deep `?:` ternary trees.
- **C674x problem**: Deep ternary trees use all `6` predicate registers or add conditional branches, which prevents VLIW software pipelining.
- **Result**: The inner loop uses fewer branches and fewer predicate registers.

---

## 4. Redundant Clamp and Floor Elision (`rewriter.py`)

`elide_redundant_clamps_and_floor` removes duplicate `fminf`/`fmaxf` clamps and unnecessary `floorf` calls when the AST proves a value is already bounded or integral.

- **Faust output**: Composed `stdfaust.lib` primitives (such as `de.fdelay`) add multiple `fminf`/`fmaxf` and `floorf` calls around delay indices.
- **C674x problem**: Each extra `floorf` becomes an inline multi-cycle `sh_floorf` sequence on the critical path of every delay read.
- **Result**: The inner loop runs fewer instructions and has shorter dependency chains.

---

## 5. Slot-0 Liveness Packing (`c_ast.py`, `emitter.py`)

Faust stores each `N`-sample recursive signal in an `[N + 1]` array such as `fRec0[2]`. Slot `[0]` holds the current sample, and slots `[1..N]` hold samples from previous frames.

- **Faust output**: Faust stores the full `fRec[N + 1]` array (including slot `[0]`) in `mydsp` across blocks, even when the loop always overwrites slot `[0]` before reading it.
- **C674x problem**: Storing dead slot `[0]` values wastes 33% to 50% of the `188 B` `instance[2]` fast-state budget and adds extra memory loads and stores.
- **Action**: `analyze_slot0_liveness` checks every control-flow path in the `16`-sample loop. If every path writes slot `[0]` before reading it, the emitter removes slot `[0]` from `instance[2]` and stores the current sample in a local `float` register.
- **Result**: Fast state stays below `188 B`, and the loop performs fewer memory loads and stores.

---

## 6. Shift-Loop Unrolling and Integer Op Unwrapping (`c_backend.py`)

[c_backend.py](../zoom_faust_fx/postprocess/c_backend.py) simplifies two Faust C patterns before kernel emission:

- **`_unroll_shift_loops_ast`**: For multi-tap recurrences (`N >= 3`), Faust emits an inner shift loop (`for (j = N; j > 0; j--) fRec[j] = fRec[j - 1];`). Because TI `cl6x` can `SPLOOP` only the innermost loop, this inner loop prevents pipelining of the `16`-sample audio loop. The pass unrolls the inner loop into flat scalar moves.
- **`_unwrap_faust_int_ops_ast`**: Faust wraps integer delay math in overflow-safe helper ops (`faust_wrap_add`/`sub`/`mul`) and extra casts around power-of-two masks (`& (N - 1)`). The pass unwraps them into direct integer operations.

---

## 7. Q31 LFO Loop Fission (`emitter.py`)

When an effect uses the Zoom-specific LFO helpers from `pedal.lib` (`pd_osc`, `pd_osccos`, `pd_oscp`, `pd_quadosc`, `pd_triosc`, `pd_osc_spread`, `pd_quad4`, `pd_lf_sawpos`, `pd_lf_sawpos_phase`, `pd_lf_saw`, `pd_lf_trianglepos`, `pd_lf_triangle`, `pd_lf_squarewavepos`, `pd_lf_squarewave`, `pd_lf_sh`), [faust_bridge.py](../zoom_faust_fx/faust_bridge.py) shadows `effects/pedal.lib` with [lib_c674x/pedal.lib](../zoom_faust_fx/lib_c674x/pedal.lib) so Faust emits `__sh_lfo_*` marker calls. `_build_lfo_loop1_c` then splits those LFO generators out of the main audio loop into a separate `16`-sample **Loop 1**. Loop 1 runs **every 16-sample audio block** immediately before the main DSP loop (not at effect initialization time). Standard Faust `os.*` oscillators (such as `os.osc` or `os.phasor`) are not hoisted into Loop 1 and remain in the main float loop.

- **Faust output**: Standard `os.*` oscillators allocate large wavetables (`ftbl0`) or run float phase accumulators (`floorf` wrap plus inline `sh_sinf`/`sh_cosf`) inside the main audio loop.
- **C674x problem**: Running LFO math inside the main audio loop increases register pressure and uses functional units needed by the audio DSP.
- **Action**: Loop 1 advances 32-bit Q31 phase accumulators (fixed-point phase across the full 32-bit integer range, so `ph += inc` wraps automatically at one cycle with no branch), shares phase accumulators across same-rate LFOs, and fills small stack arrays (`float lfo_buf[SH_FRAMES]`). The main audio loop then reads `lfo_buf[i0]`.
- **Result**: Splitting the loops reduces register pressure so TI `cl6x` can schedule both loops cleanly with `#pragma MUST_ITERATE(SH_FRAMES, SH_FRAMES)` and `restrict` pointers.
