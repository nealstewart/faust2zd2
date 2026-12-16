# `faust2zd2` CLI Reference

`faust2zd2` is the unified 4-pillar command-line interface for building, checking, auditing, auditioning, and installing Faust DSP effects for Zoom MS Plus pedals (such as the MS-70CDR+).

```bash
faust2zd2 [--version] [--stomphacks-dir PATH] <command> [options]
# or without installing the console script:
python -m faust2zd2.cli <command> [options]
```

## Command Tree Overview

```text
faust2zd2
├── build
│   ├── zd2 <target...>          # Compile .dsp / dir into gen/, .ZD2, .ZIC, REPORT.md
│   └── wasm                     # Compile committed gen/*.c kernels into web/dist/ WASM catalog
├── check
│   ├── zd2 <target...>          # Offline CRC32, round-trip, envelope, catalog, ZIC, REPORT.md
│   ├── fresh [target...]        # Committed gen/*.c freshness gate (or --stamp)
│   ├── benchmark [target...]    # C674x VLIW cycle, memory-hierarchy & gain-staging analysis
│   ├── calibrate [effects...]   # Native C-kernel signal calibration (Guitar / 808+909+303)
│   └── aliasing [slugs...]      # 1x-vs-8x oversampled chirp aliasing & 1x-vs-2x SR-drift checks
├── web
│   ├── serve (alias: audition)  # Serve the WebAssembly Pedalboard Auditioner
│   └── studio                   # Launch faust2zd2 Studio web IDE & server
└── pedal                        # Physical hardware operations via stomphacks/tools-pedal/
    ├── ports [--probe]
    ├── connect [--out DIR]
    ├── backup [--out DIR] [--selftest]
    ├── selftest
    └── install <target>
```

### Ergonomic Shorthands & Root Aliases

All legacy and high-frequency commands work directly at the top level:

| Shorthand / Alias | Equivalent Canonical Command |
|---|---|
| `faust2zd2 build <target>` | `faust2zd2 build zd2 <target>` |
| `faust2zd2 check <target>` | `faust2zd2 check zd2 <target>` |
| `faust2zd2 benchmark ...` | `faust2zd2 check benchmark ...` |
| `faust2zd2 calibrate ...` | `faust2zd2 check calibrate ...` |
| `faust2zd2 aliasing ...` | `faust2zd2 check aliasing ...` |
| `faust2zd2 install ...` | `faust2zd2 pedal install ...` |
| `faust2zd2 studio ...` | `faust2zd2 web studio ...` |

### Universal Target Resolution

Commands accepting `<target>` resolve any of these forms consistently:
- **Bare slug**: `rotgnaw` → resolves to `effects/rotgnaw` (and its `.dsp`, `gen/`, or `build/XX*.ZD2` depending on command)
- **Effect directory**: `effects/rotgnaw`
- **Source file**: `effects/rotgnaw/rotgnaw.dsp`
- **Packaged module**: `effects/rotgnaw/build/XXRTGNAW.ZD2`
- **All effects**: `--all` or `effects/`

## Global Options

| Option | Description |
|---|---|
| `--version` | Print `faust2zd2 <version>` and exit. |
| `--stomphacks-dir PATH` | Path to a checked-out `stomphacks` repository. Overrides `STOMPHACKS_DIR` and automatic sibling/vendor detection. |

---

## 1. `build` — Produce Artifacts

### `build zd2` *(shorthand: `build <target>`)*

```bash
faust2zd2 build [zd2] <target...> [--all] [--out DIR] [--manifest FILE] [--icon FILE] [--no-strip] [--no-benchmark] [-j N] [--json]
```

| Argument / Flag | Default | Description |
|---|---|---|
| `targets` | *(required unless `--all`)* | One or more effect slugs, directories, or `.dsp` files. |
| `--all` | `false` | Build all Faust effects in `effects/`. |
| `--out DIR` | `<effect>/build/` | Override output directory (single target only). |
| `--manifest FILE` | auto-generated | Supply or override `manifest.json` (single target only). |
| `--icon FILE` | auto-generated | Optional PNG or `.ZIC` icon override (single target only). |
| `--no-strip` | `false` | Preserve DWARF debug info and symbol table in the embedded ELF blob. |
| `--no-benchmark` | `false` | Skip the C674x VLIW cycle/memory benchmark step. |
| `-j N`, `--jobs N` | `min(8, CPU count)` for multi-target, `1` for single target | Number of parallel build workers (`-j 1` forces sequential streaming output). |
| `--json` | `false` | Emit machine-readable JSON (object for 1 target, array ordered by input targets for multiple). |

**Exit Codes:** `0` if all builds passed `REPORT.md` verification; `1` on build or verification failure; `2` on invalid usage/target.

### `build wasm`

```bash
faust2zd2 build wasm
```

Compiles all committed `gen/*.c` kernels into WebAssembly modules and builds `web/dist/effects.json`, icons, and dry audio samples via `web/build_wasm.py`. Respects `--stomphacks-dir`.

---

## 2. `check` — Verification, Freshness & DSP Audits

### `check zd2` *(shorthand: `check <target>`)*

```bash
faust2zd2 check [zd2] <target...> [--all] [--json]
```

Runs offline checks on packaged `.ZD2` modules: CRC32 integrity, round-trip parsing, container envelope limits, stock catalog ID collision checks, `.ZIC` icon validation, and `REPORT.md` verification.

**Exit Codes:** `0` if all checks pass; `1` if any check fails; `2` on unresolved target.

### `check fresh`

```bash
faust2zd2 check fresh [target...] [--stamp] [--json]
```

Verifies that committed `effects/<slug>/gen/<slug>.c` + `gen/manifest.json` match the current `source_sha256` fingerprint of `<slug>.dsp` + `pedal.lib`.

| Flag | Default | Description |
|---|---|---|
| `targets` | all Faust effects | Optional slug(s) or path(s) to check (required with `--stamp`). |
| `--stamp` | `false` | Re-stamp `source_sha256` in `gen/manifest.json` without rebuilding (for comment-only `.dsp` edits). |
| `--json` | `false` | Emit machine-readable JSON (`passed`, `checked`, `problems` or `stamped`, `errors`). |

**Exit Codes:** `0` if all checked effects are fresh (or stamped); `1` if any are stale/missing; `2` on invalid target.

### `check benchmark` *(alias: `benchmark`)*

```bash
faust2zd2 check benchmark [target...] [--all] [--strict] [--json]
```

| Flag | Default | Description |
|---|---|---|
| `targets` | `effects/` | Effect slug(s), `.dsp`, `.audio.dis`, effect dir(s), or `effects/`. |
| `--all` | `false` | Benchmark all effects in `effects/`. |
| `--strict` | `false` | Exit with code `1` if any effect reports a non-`OK` gain-staging status. |
| `--json` | `false` | Emit a JSON array of per-effect benchmark & gain-staging objects. |

### `check calibrate` *(alias: `calibrate`)*

```bash
faust2zd2 check calibrate [--guitar] [--electronic | --808] [--all] [--matrix] [--no-aliasing] [effects...]
```

Compiles each effect's generated C kernel into a native host DLL via `tests/c_harness.py` and runs manifest-aware signal sweeps.

| Flag | Default | Description |
|---|---|---|
| `effects` | profile defaults | Effect slugs or paths. Cannot be combined with `--all`. |
| `--guitar` | both profiles if neither given | Electric guitar profile (`0.05 / 0.15 / 0.35 RMS`, `330 Hz`, `82..3500 Hz` EQ). |
| `--electronic`, `--808` | both profiles if neither given | 808 + 909 + 303 line/bus profile (`0.10 / 0.25 / 0.55 RMS`, 12 drum hits, per-drum knob exploration). |
| `--all` | `false` | Analyze every effect with a generated C kernel under `effects/*/gen/`. |
| `--matrix` | `false` | Run isolated 1D knob sweeps and 2D pairwise interaction grids. |
| `--no-aliasing` | `false` | Skip the built-in single-tone FFT aliasing checks. |

### `check aliasing` *(alias: `aliasing`)*

```bash
faust2zd2 check aliasing [--heavy] [--intentional] [--threshold DB] [--min-intentional-alias DB] [--max-sr-drift DB] [--no-sr-drift] [slugs...]
```

Runs 1x-vs-2x sample-rate invariance (`1x/2x Drift`) and 1x-vs-8x oversampled chirp aliasing (`Mean` / `Peak`) checks. Effects with `declare zd2_intentional_aliasing "true";` are verified against `--min-intentional-alias`.

| Status Badge | Meaning |
|---|---|
| `CLEAN` | Clean effect passed `worst_mean <= --threshold`. |
| `WARN` / `ALIAS` | Clean effect exceeded `--threshold` (fails exit code). |
| `SR_DRIFT` | Clean effect exceeded `--max-sr-drift` (fails unless `--no-sr-drift`). |
| `INTENTIONAL` | Intentional lo-fi/DAC/glitch effect passed `worst_mean >= --min-intentional-alias`. |
| `TOO_CLEAN` | Intentional effect fell below `--min-intentional-alias` (fails exit code). |

---

## 3. `web` — Browser Surfaces

### `web serve` *(alias: `web audition`)*

```bash
faust2zd2 web serve [--host HOST] [--port PORT] [--rebuild] [--open]
```

Serves the static WebAssembly Pedalboard Auditioner (`web/serve.py`, default `http://127.0.0.1:8765/`). Pass `--rebuild` to recompile WASM modules before serving and `--open` to open the browser automatically.

### `web studio` *(alias: `studio`)*

```bash
faust2zd2 web studio [--host HOST] [--port PORT] [--open]
```

Starts the local FastAPI/Uvicorn backend (`faust2zd2.server.app:app`) serving the interactive browser IDE and live auditioner at `http://<host>:<port>/studio.html` (default `127.0.0.1:8000`).

---

## 4. `pedal` — Physical Pedal Operations (via `stomphacks`)

All `pedal` subcommands wrap `stomphacks/tools-pedal/` scripts using the resolved `--stomphacks-dir` / `STOMPHACKS_DIR`:

```bash
faust2zd2 pedal ports [--probe]
faust2zd2 pedal connect [--out DIR]               # default: session
faust2zd2 pedal backup [--out DIR] [--selftest]   # default: backup
faust2zd2 pedal selftest
faust2zd2 pedal install <target> [--dry-run] [--free-margin-kb KB]
```

`pedal install` (and root alias `faust2zd2 install`) resolves bare slugs, effect dirs, or `.ZD2` paths to the built `.ZD2` file before invoking `pedal_diy.py install`.
