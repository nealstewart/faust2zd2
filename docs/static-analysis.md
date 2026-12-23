# Static Analysis

`faust2zd2` runs static analysis at four stages of the build pipeline:
- Faust `.dsp` source files
- Generated C syntax trees (`tree-sitter-c`)
- TI C674x disassembly files (`.audio.dis`)
- Packaged `.ZD2` container files

Static analysis checks hardware safety, memory limits, source freshness, DSP load, and sample-rate scaling before a binary reaches a pedal or a VST3 host. Refer to [docs/c674x-adaptation.md](c674x-adaptation.md) and [docs/optimizations.md](optimizations.md) for related build details.

---

## 1. C Syntax Tree and Type Analysis (`c_ast.py`)

[faust2zd2/postprocess/c_ast.py](../faust2zd2/postprocess/c_ast.py) parses generated C99 code with `tree-sitter-c` into a Concrete Syntax Tree (CST). It provides three analysis tools:

- **Type inference (`CTypeEnv`)**: Tracks the C types (`float`, `int`, `uint32_t`, and pointers) of local variables and struct fields. The rewriter uses these types to separate float division from integer division.
- **Def-use liveness (`analyze_slot0_liveness`)**: Checks each control-flow path in the `16`-sample loop. It proves whether the loop always writes slot `[0]` of a recursive state array before it reads slot `[0]`.
- **State access collection (`collect_dsp_accesses`)**: Lists all reads and writes of `dsp->*` fields across the generated C functions.

---

## 2. Fail-Closed Allowlist Validation (`allowlist.py`)

[allowlist.py](../faust2zd2/postprocess/allowlist.py) checks Faust effects before and after `faust -lang c`:

- `validate_faust_allowlist(dsp_text)`: Checks that the `.dsp` file imports only `stdfaust.lib`, `pedal.lib`, or a local `helpers.lib`. It rejects blocked Faust modules (`pm.*`, `ho.*`, `sy.*`, `dx.*`, `wd.*`, `wa.*`).
- `validate_faust_c_output(faust_c_code)`: Scans the generated C code for blocked UI calls (`addHorizontalBargraph`, `addVerticalBargraph`) and unapproved FFI calls. This check does not run `faust -e` macro expansion.

---

## 3. Memory Budget and Limit Checks (`models.py`, `emitter.py`)

Before `.ZD2` packaging, [models.py](../faust2zd2/postprocess/models.py) and [emitter.py](../faust2zd2/postprocess/emitter.py) check the Zoom MS Plus hardware limits:

- **Fast state (`instance[2]`)**: Must not exceed `188` bytes.
- **External SDRAM (`instance[3]`)**: Must not exceed `529,200` bytes (or the declared `zd2_sdram_limit`).
- **Parameter count**: Must contain `1` to `10` UI controls (`hslider`, `vslider`, `nentry`, `checkbox`, or `button`).

---

## 4. Disassembly Safety, VLIW Cycles, and DSP Load (`benchmark.py`)

After TI `cl6x` compiles the kernel, [benchmark.py](../faust2zd2/benchmark.py) checks the `.audio.dis` file in five steps.

### Step 1: Safety Pre-Check

`analyze_dis_file` scans the cleaned disassembly. It fails if it finds a `CALL` instruction, a `CALLP` instruction, or a `B14` global-pointer reference.

### Step 2: VLIW Execute-Packet Cycle Count

`count_vliw_cycles_in_lines` counts C674x VLIW execute packets:
- Each non-parallel instruction starts a new execute packet (`+1` cycle).
- Each `||` parallel instruction runs in the same cycle (`+0` cycles).
- `NOP N` adds `N` cycles. `BNOP ..., N` adds `1 + N` cycles.
- Each `LD` or `ST` instruction on `B15` counts as one stack spill.

### Step 3: Loop Classification and Block Cycles

The analyzer finds all non-overlapping active loops (`SPLOOP` blocks and backward branches) before the main function return (`B` or `BNOP` to `B3` or `A1`). It ignores cold bypass loops after the main return. It sums all active loop cycles with the straight-line prologue and epilogue, then labels the function by its highest-cost loop:

| Loop Type | Detection Rule | Per-Loop Cycle Formula |
|---|---|---|
| `SPLOOP(II=N)` | `SPLOOP`, `SPLOOPD`, or `SPLOOPW <II>` through `SPKERNEL` | `16 * II + body_cyc` |
| `SW-Pipelined` / `Scalar-VLIW` | Backward branch (`B` or `BNOP` to `$C$L*` + 5-cycle delay slot), excluding forward-skipped paths | `iter_cyc * trip_count` (`13` if `SUB ..., 0x4` prologue exists, else `16`) |
| `Flat` | No loop found | Straight-line packet count |

### Step 4: Memory Stall Model

The analyzer estimates cache and external SDRAM stalls from static non-stack memory loads (`LDW`, `LDNDW`, `LDDW` without `B15`) in the active function body. This matches the 64-byte (`16`-float) C674x L1D cache lines:
- `uses_sdram`: True if the active disassembly loads `instance[3]` (`*[+]?[AB]\d+\[3\]`).
- `non_stack_loads`: Count of static `LDW`, `LDNDW`, and `LDDW` instructions without `B15` (`count_non_stack_loads`).
- `l1d_l2_stall`: `min(non_stack_loads, 8) * 4` without SDRAM, or `non_stack_loads * 6` with SDRAM.
- `sdram_stall`: `max(1, non_stack_loads // 4) * 75` when `uses_sdram` is true, or `0` when false.

### Step 5: `dspload` Calculation

The analyzer converts total block cycles to the Zoom MS Plus `270`-unit scale (`240.0` cycles per unit; `270.0` units = `64,800` cycles per block):

```text
total_estimated_cycles = vliw_cycles + l1d_l2_stall + sdram_stall
dspload_estimate       = clamp(2.0, 270.0, round(total_estimated_cycles / 240.0, 2))
dspload_pct            = (dspload_estimate / 270.0) * 100
```

Run `faust2zd2 check benchmark <slug>` (with optional `--json` or `--strict`) to view these metrics and host gain-staging checks.

---

## 5. Offline Container and Source Freshness Checks (`safety.py`, `source_hash.py`)

- **`.ZD2` verification (`faust2zd2 check <slug>`)**: [safety.py](../faust2zd2/safety.py) checks CRC32 checksums, binary round-trip parsing, container envelope limits, stock catalog ID collisions, `.ZIC` icon format, and `REPORT.md`.
- **Kernel freshness (`faust2zd2 check fresh`)**: [source_hash.py](../faust2zd2/source_hash.py) hashes `<slug>.dsp`, `pedal.lib`, and local `helpers.h`/`helpers.lib` into `source_sha256`. It compares that hash against `gen/manifest.json`.

---

## 6. Sample-Rate (SR) Taint Analysis (`sr_taint.py`)

Zoom MS Plus pedals run at a fixed `44.1 kHz` sample rate. VST3 hosts and oversampled builds run the same `.dsp` code at `48 kHz`, `88.2 kHz`, `96 kHz`, `192 kHz`, or `352.8 kHz`. If a `.dsp` file uses raw `44.1 kHz` sample counts or filter coefficients, its delay times, cutoff frequencies, and modulation rates change at higher sample rates.

[faust2zd2/postprocess/sr_taint.py](../faust2zd2/postprocess/sr_taint.py) runs a `tree-sitter-c` taint pass on raw Faust `-lang c` output before `_fold_inline_consts_44100` replaces `fSampleRate` with `44100`. Runtime 1x-vs-2x SR-drift tests only check default knob and mode settings. Static SR-taint checks all modes and all conditional branches.

### Two-Bit Taint Model (`SR_TAINTED` and `EXEMPT_TAINTED`)

Taint analysis attaches tags to values and tracks those tags through `instanceConstants` and `compute`. `sr_taint.py` tracks two independent tags through assignments, arithmetic, C casts (`(int)` and `(float)`), `ba.latch` / `ba.sAndH` holds, and math calls:

1. **`SR_TAINTED` (4-value dimensional lattice: `NONE`, `POS`, `NEG`, `ANY`)**:
   - The pass marks `sample_rate` and `dsp->fSampleRate` as `POS` (scales directly with sample rate).
   - Reciprocal expressions such as `1.0 / ma.SR` or `2 * pi * fc / ma.SR` resolve to `NEG` (scales inversely with sample rate).
   - Nonlinear expressions such as `exp(-w / SR)` or `1.0 - 44.1 / SR` resolve to `ANY`.
   - Control-rate `si.smoo` smoothers divide their input degree by `NEG` (`44.1 / SR`). As a result, a smoothed knob (`knob : si.smoo`) stays `NONE`, while a smoothed delay (`pd_ms2samp(ms) : si.smoo`) resolves to `POS`.
   - Frequency clamps such as `fminf(fc_expr, 0.45 * SR)` keep `NONE` so multiplying by `2 * pi / SR` does not cancel `NEG * POS` to `NONE`.
   - Audio-path outputs (`input0`, `input1`, ring buffers `fVec`, and audio `fRec` states) do not pass `SR_TAINTED` to downstream recurrences. This ensures an unscaled filter after an SR-scaled filter still fails.

2. **`EXEMPT_TAINTED` (value-level exemption)**:
   - In [pedal.lib](../faust2zd2/lib/pedal.lib), `pd_sr_exempt(x) = x;` is a zero-cost identity at runtime.
   - During `faust2zd2 check sr`, a temporary shadow `pedal.lib` replaces it with `ffunction(float __pd_sr_exempt(float), "", "")(x)`. Faust keeps `__pd_sr_exempt(...)` in the C AST.
   - The pass marks `__pd_sr_exempt(...)` as `EXEMPT_TAINTED`. Checked operations that carry `EXEMPT_TAINTED` pass without error and appear in the separate `exemptions` list.

3. **Conditional branch coverage (`cond ? a : b`)**:
   - A branch is covered if it carries `SR_TAINTED` or `EXEMPT_TAINTED`.
   - Both branches must be covered unless one branch is a trivial sentinel (`0`, `1`, or `-1`, such as a mute or bypass branch).
   - If one non-trivial branch is covered and the other branch is not, the expression resolves to `NONE` with `partial_branch = True`. Checked operations then report the unscaled branch.

### Two-Rule Discrete-Time Check

Stateless math does not depend on sample rate. Sample-rate dependence can only enter a discrete-time DSP graph through two memory operators: a multi-sample delay (`z^-D`) or a self-recursive state update (`z^-1` feedback). `sr_taint.py` checks these two general rules in the `compute` sample loop. An operation fails if its control parameters carry neither `SR_TAINTED` nor `EXEMPT_TAINTED`.

| Rule (`kind`) | Discrete-Time Operator | C AST Pattern | Covered Patterns | Skipped / Allowlisted | Fix |
|---|---|---|---|---|---|
| `delay_read_index` | Multi-sample delay (`z^-D`, `D > 2`) | Ring-buffer read `dsp->fVecK[(IOTA - idx) & mask]` (`size >= 8`), after unwrapping clamps and interpolation neighbor offsets | Fixed delays, modulated delays, comb/allpass delay taps | Offsets `<= 2` samples (`z^-1`/`z^-2`, ADAA); latched SR-scaled delays | `pd_ms2samp(ms)`, `ma.SR / 44100.0`, or `pd_sr_exempt` |
| `state_recurrence` | Recursive state update (`z^-1` feedback) | Any self-recursive `dsp->fRecK[0] = rhs` referencing `dsp->fRecK[1..2]` | 1-pole EMAs, `si.smooth`, `fi.dcblocker`, biquads, SVFs, `[0, 1)` and arbitrary-modulus phasors, sample counters, ramp slopes, nonlinear slew limiters | `ba.latch` / `ba.sAndH` holds; SR-tainted `si.smoo`; 1st-order allpasses (`pd_allpass1` / HIIR halfband) | `pd_ema_hz`, `pd_ema_ms`, `si.smooth(ba.tau2pole(...))`, `pd_osc`, `hz / ma.SR`, or `pd_sr_exempt` |

### Exemptions and Usage

- **Value-level exemption**: Wrap intentionally host-sample-rate constants (such as `pd_decim4_butter` or 2:1 halfband coefficients) in `pd_sr_exempt(x)`. Exempt operations pass and appear in `exemptions`.
- **Whole-effect opt-out**: Add `declare zd2_host_sr_only "true";` to skip the pass (`status = "skipped"`, `opt_out = True`).
- **CLI**: Run `faust2zd2 check sr [slugs...] [--json]`. The command exits `0` on pass and `1` on findings.
- **Studio (`POST /api/verify`)**: Stage 2 runs `analyze_dsp_sr_taint`, returns the `sr_taint` object, and sets the Stage 2 status to `warn` when findings exist.
