# Static Analysis

`zoom-faust-fx` runs static analysis at four stages of the pipeline: on Faust `.dsp` source, on generated C syntax trees (`tree-sitter-c`), on TI C674x disassembly (`.audio.dis`), and on packaged `.ZD2` containers.

Static analysis enforces hardware safety, memory limits, source freshness, and DSP load budgets before any binary touches a physical pedal. See also [docs/c674x-adaptation.md](c674x-adaptation.md) and [docs/optimizations.md](optimizations.md).

---

## 1. C Syntax Tree and Type Analysis (`c_ast.py`)

[zoom_faust_fx/postprocess/c_ast.py](../zoom_faust_fx/postprocess/c_ast.py) parses generated C99 code with `tree-sitter-c` into a Concrete Syntax Tree (CST) and provides three analysis primitives:

- **Type inference (`CTypeEnv`)**: Tracks the C types (`float`, `int`, `uint32_t`, pointers) of local variables and struct fields so rewriters separate float division from integer division.
- **Def-use liveness (`analyze_slot0_liveness`)**: Checks every control-flow path in the `16`-sample loop to prove whether a recursive state array's slot `[0]` is always overwritten before it is read.
- **State access collection (`collect_dsp_accesses`)**: Collects all read and write references to `dsp->*` fields across the generated functions.

---

## 2. Fail-Closed Allowlist Validation (`allowlist.py`)

[allowlist.py](../zoom_faust_fx/postprocess/allowlist.py) validates Faust effects before and after `faust -lang c`:

- `validate_faust_allowlist(dsp_text)`: Verifies that imports use only `stdfaust.lib`, `pedal.lib`, or a local `helpers.lib`. It rejects blocked modules (`pm.*`, `ho.*`, `sy.*`, `dx.*`, `wd.*`, `wa.*`).
- `validate_faust_c_output(faust_c_code)`: Scans generated C code for banned UI calls (`addHorizontalBargraph`, `addVerticalBargraph`) and unauthorized FFI calls without running exponential `faust -e` macro expansion.

---

## 3. Memory Budget and Constraint Analysis (`models.py`, `emitter.py`)

Before `.ZD2` packaging, [models.py](../zoom_faust_fx/postprocess/models.py) and [emitter.py](../zoom_faust_fx/postprocess/emitter.py) verify hard MS Plus limits:

- **Fast state (`instance[2]`)**: Must stay at or below `188` bytes.
- **External SDRAM (`instance[3]`)**: Must stay at or below `529,200` bytes.
- **Parameter count**: Must contain `1` to `10` UI controls (`hslider`, `vslider`, `nentry`, `checkbox`, `button`).

---

## 4. Disassembly Safety, VLIW Cycle, and DSP Load Estimation (`benchmark.py`)

After TI `cl6x` compiles the kernel, [benchmark.py](../zoom_faust_fx/benchmark.py) analyzes the `.audio.dis` disassembly in five steps:

### Step 1: Safety Pre-Check

`analyze_dis_file` scans the cleaned disassembly and fails if it finds any `CALL`/`CALLP` instruction or any `B14` global-pointer reference.

### Step 2: VLIW Execute-Packet Cycle Counting

`count_vliw_cycles_in_lines` counts C674x VLIW execute packets:
- Each non-parallel instruction starts a new execute packet (`+1` cycle).
- Each `||` parallel instruction runs in the same cycle (`+0` cycles).
- `NOP N` adds `N` cycles. `BNOP ..., N` adds `1 + N` cycles.
- Any `LD` or `ST` instruction on `B15` counts as a stack spill.

### Step 3: Loop Classification and Block VLIW Cycles

The analyzer identifies all non-overlapping active loops (`SPLOOP` blocks and backward branches) before the main function return (`B`/`BNOP` to `B3`/`A1`), excluding cold fail-closed/bypass loops placed after the main return. It sums every active loop's cycles plus the straight-line prologue and epilogue, and labels the function by its highest-cost primary loop:

| Loop Type | Detection Rule | Per-Loop VLIW Cycles Formula |
|---|---|---|
| `SPLOOP(II=N)` | `SPLOOP` / `SPLOOPD` / `SPLOOPW <II>` through `SPKERNEL` | `16 * II + body_cyc` |
| `SW-Pipelined` / `Scalar-VLIW` | Backward branch (`B` / `BNOP` to `$C$L*` + 5-cycle delay slot), excluding unreachable forward-skipped paths | `iter_cyc * trip_count` (`trip_count = 13` if `SUB ..., 0x4` prologue is found, else `16`) |
| `Flat` | No loop found | Straight-line packet count |

### Step 4: Memory-Hierarchy Stall Model

The analyzer estimates cache and external SDRAM stalls from static non-stack memory loads (`LDW`, `LDNDW`, `LDDW` not referencing `B15`) in the active function body (matching C674x's 64-byte / 16-float L1D cache lines):
- `uses_sdram`: True if the active disassembly loads `instance[3]` (`*[+]?[AB]\d+\[3\]`).
- `non_stack_loads`: Count of static `LDW`/`LDNDW`/`LDDW` instructions without `B15` (`count_non_stack_loads`).
- `l1d_l2_stall`: `min(non_stack_loads, 8) * 4` without SDRAM, or `non_stack_loads * 6` with SDRAM.
- `sdram_stall`: `max(1, non_stack_loads // 4) * 75` when `uses_sdram` is true, otherwise `0`.

### Step 5: Conversion to `dspload`

The total block cycle estimate converts to the Zoom MS Plus `270`-unit scale (`240.0` cycles per raw unit, so `270.0` raw ≈ `64,800` cycles/block):

```text
total_estimated_cycles = vliw_cycles + l1d_l2_stall + sdram_stall
dspload_estimate       = clamp(2.0, 270.0, round(total_estimated_cycles / 240.0, 2))
dspload_pct            = (dspload_estimate / 270.0) * 100
```

Run `zoom-faust-fx check benchmark <slug>` (with optional `--json` or `--strict`) to view these metrics alongside host gain-staging measurements.

---

## 5. Offline Container and Source Freshness Checks (`safety.py`, `source_hash.py`)

- **`.ZD2` verification (`zoom-faust-fx check <slug>`)**: [safety.py](../zoom_faust_fx/safety.py) verifies CRC32 integrity, binary round-trip parsing, container envelope limits, stock catalog ID collisions, `.ZIC` icon structure, and `REPORT.md`.
- **Kernel freshness (`zoom-faust-fx check fresh`)**: [source_hash.py](../zoom_faust_fx/source_hash.py) hashes `<slug>.dsp`, `pedal.lib`, and any local `helpers.h`/`helpers.lib` into `source_sha256` and compares it against `gen/manifest.json`.
