# Compiler Optimizations

`zoom-faust-fx` optimizes Faust's generated C code to fit inside the Zoom MS Plus DSP budget (`270` units) and fast-state limit (`188 B`), and to help TI `cl6x` software-pipeline (`SPLOOP`) the `16`-sample audio loop.

Each pass uses the `tree-sitter-c` syntax tree and span-based `apply_edits` engine in [c_ast.py](../zoom_faust_fx/postprocess/c_ast.py). See also [docs/static-analysis.md](static-analysis.md) and [docs/c674x-adaptation.md](c674x-adaptation.md).

---

## 1. Compile-Time Constant Folding at `44100 Hz` (`emitter.py`)

`_fold_inline_consts_44100` in [emitter.py](../zoom_faust_fx/postprocess/emitter.py) computes `fConst*` declarations (derived from `fSampleRate = 44100`) at compile time.

- **Reason**: Zoom MS Plus pedals always run at `44100 Hz`.
- **Result**: The pass removes runtime setup math and removes `fConst*` fields from `instance[2]`. TI `cl6x` then folds literal constants directly into instructions.

---

## 2. Block-Rate Smoother Hoisting (`rewriter.py`)

`hoist_block_rate_smoothers` in [rewriter.py](../zoom_faust_fx/postprocess/rewriter.py) finds `si.smoo` smoothers and slow parameter math inside the `16`-sample loop. It moves invariant calculations outside the loop to block rate (once per 16 frames).

- **Reason**: Computing filter coefficients 16 times per block wastes VLIW cycles and registers.
- **Result**: The inner loop becomes smaller, uses fewer registers, and pipelines into `SPLOOP` more often.

---

## 3. `selectn` Lookup-Table Collapse (`rewriter.py`)

`collapse_selectn_luts` finds nested ternary trees from Faust `ba.selectn` selectors. It replaces constant-value trees with compact lookup expressions.

- **Reason**: Deep ternary branches block C674x VLIW software pipelining.
- **Result**: The inner loop uses fewer branches and fewer predicate registers.

---

## 4. Redundant Clamp and Floor Elision (`rewriter.py`)

`elide_redundant_clamps_and_floor` removes duplicate `fminf`/`fmaxf` clamps and unnecessary `floorf` calls when the AST shows that a value is already bounded or integral.

- **Reason**: Faust libraries often stack extra clamps and floor calls around delay indices.
- **Result**: The inner loop runs fewer instructions and has shorter dependency chains.

---

## 5. Slot-0 Liveness Packing (`c_ast.py`, `emitter.py`)

Faust stores each recursive signal in a small state array such as `fRec0[2]`. Index `[0]` holds the current sample, and indices `[1..N]` hold samples from previous frames.

`analyze_slot0_liveness` checks every control-flow path in the `16`-sample loop body:

- **Condition**: On every path, the loop writes a new value to slot `[0]` before any instruction reads slot `[0]`. Because the loop overwrites slot `[0]` first, the old value from the previous audio block is never used.
- **Action**: The emitter removes slot `[0]` from the persistent `instance[2]` state struct and keeps only the history slots (`[1..N]`). It holds the current sample in a temporary local `float` variable in a CPU register.
- **Result**: Fast state stays below the `188 B` hardware limit, and the loop performs fewer memory loads and stores.

---

## 6. Shift-Loop Unrolling and Integer Op Unwrapping (`c_backend.py`)

[c_backend.py](../zoom_faust_fx/postprocess/c_backend.py) simplifies two Faust C patterns before kernel emission:

- `_unroll_shift_loops_ast`: Unrolls small fixed shift loops (`for (j = N; j > 0; j--) fRec[j] = fRec[j - 1];`) into flat scalar moves. Nested inner loops prevent `cl6x` from pipelining the outer `16`-sample loop.
- `_unwrap_faust_int_ops_ast`: Removes redundant integer casts and wrapper ops around delay index masks (`& (N - 1)`).

---

## 7. Q31 LFO Loop Fission (`emitter.py`)

When an effect uses the Zoom-specific LFO helpers from `pedal.lib` (`pd_osc`, `pd_osccos`, `pd_oscp`, `pd_quadosc`, `pd_triosc`, `pd_osc_spread`, `pd_quad4`, `pd_lf_sawpos`, `pd_lf_sawpos_phase`, `pd_lf_saw`, `pd_lf_trianglepos`, `pd_lf_triangle`, `pd_lf_squarewavepos`, `pd_lf_squarewave`, `pd_lf_sh`), [faust_bridge.py](../zoom_faust_fx/faust_bridge.py) shadows `effects/pedal.lib` with [lib_c674x/pedal.lib](../zoom_faust_fx/lib_c674x/pedal.lib) so Faust emits `__sh_lfo_*` marker calls. `_build_lfo_loop1_c` then splits those LFO generators out of the main audio loop into a separate `16`-sample **Loop 1**. Loop 1 runs **every 16-sample audio block** immediately before the main DSP loop (not at effect initialization time). Standard Faust `os.*` oscillators (such as `os.osc` or `os.phasor`) are not hoisted into Loop 1 and remain in the main float loop.

- **Action**: Loop 1 advances 32-bit Q31 phase accumulators (fixed-point phase across the full 32-bit integer range, so `ph += inc` wraps automatically at one cycle with no branch) and fills small stack arrays (`float lfo_buf[SH_FRAMES]`) for the current block. The main audio loop then reads `lfo_buf[i0]`.
- **Result**: Splitting the loops lowers register pressure so TI `cl6x` can schedule both loops cleanly with `#pragma MUST_ITERATE(SH_FRAMES, SH_FRAMES)` and `restrict` pointers.
