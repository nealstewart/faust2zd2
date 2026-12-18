# faust2zd2

**Write custom guitar & synth effects for Zoom MultiStomp Plus pedals (like the MS-70CDR+) in [Faust](https://faust.grame.fr/) instead of hand-coding low-level C.**

`faust2zd2` compiles Faust `.dsp` effects into hardware-ready `.ZD2` / `.ZIC` modules, runs automated audio, aliasing, and DSP-load checks, and safely backs up and installs effects over USB-MIDI. It includes 4 reference stompbox examples (`examples/`) covering 100% of `pedal.lib`, and powers standalone effect packs such as [HvervEffects](https://github.com/nealstewart/hverv_effects) (60 hardware-verified effects).

> [!NOTE]
> **Unofficial open-source project.** `faust2zd2` is an independent, community-developed tool and is not affiliated with, sponsored by, or endorsed by Zoom Corporation or any other hardware manufacturer. All product names and trademarks are the property of their respective owners and are used solely to describe compatibility and historical DSP inspiration.

> [!WARNING]
> **Experimental software — use at your own risk.** Loading unofficial custom effects onto a physical Zoom MultiStomp Plus pedal carries risk; bugs could crash, freeze, or otherwise affect your pedal. Always back up your pedal first (see `vendor/stomphacks/SAFETY.md`) and test new effects in an unsaved patch slot.

### Built on `stomphacks`

A huge thank you to **thammer** for building [stomphacks](https://github.com/thammer/stomphacks), which reverse-engineered the Zoom MultiStomp Plus format, documented the hardware safety rules, and created the `.ZD2` packaging and pedal-backup toolchain that makes custom effects possible. `faust2zd2` builds directly on top of `stomphacks` as a Git submodule (`vendor/stomphacks`).

---

## 1. CLI & Coding Experience

Use `faust2zd2` as a Python package and CLI when you want to write `.dsp` files in your own editor, compile and benchmark them from the terminal, and manage effects in Git.

### Writing a Faust Effect

A `faust2zd2` effect is a single `.dsp` file (typically placed in `effects/<slug>/<slug>.dsp`) made up of three parts:

1. **`declare` metadata headers** — describe the `.ZD2` container, unique 32-bit effect ID, pedal display label, 2-character badge, and estimated DSP load.
2. **Faust UI controls (`hslider`, `nentry`, `checkbox`)** — automatically map to pedal knobs and `manifest.json` entries. Bracket tags control the knob order (`[1]`, `[2]`, …), display units (`[unit:Hz]`), built-in curves (`[curve:stock_vol]`), and help text (`[tooltip:...]`). Pipe knobs through `si.smoo` for click-free smoothing.
3. **The `process` DSP expression** — standard `stdfaust.lib` primitives (plus optional Zoom-tuned helpers from `import("pedal.lib");`), either mono (`process(x) = ...`, auto-expanded to stereo) or stereo (`process(l, r) = ...`).

#### Minimal Example (`effects/warmflt/warmflt.dsp`)

```faust
declare name "WarmFlt";
declare zd2_filename "XXWRMFLT";
declare zd2_id "07001990";
declare version "1.00";
declare zd2_display "WARM FLT";
declare zd2_badge "WF";
declare description "Warm tanh saturator and resonant low-pass filter.";
declare zd2_dspload "8";

import("stdfaust.lib");

// Pedal knobs (mapped in order [1]..[4] to manifest.json)
drive = hslider("Drive[1][tooltip:Pre-filter saturation (0..100).]", 40, 0, 100, 1) : si.smoo;
freq  = hslider("Freq[2][unit:Hz][tooltip:Low-pass cutoff (180..7500 Hz).]", 1400, 180, 7500, 1) : si.smoo;
res   = hslider("Res[3][tooltip:Filter resonance Q (0.7..10).]", 3.0, 0.7, 10.0, 0.1) : si.smoo;
level = hslider("Level[4][curve:stock_vol][tooltip:Output level (80 is unity).]", 80, 0, 100, 1) : /(80.0) : si.smoo;

// Unity-calibrated saturation for the MS Plus nominal bus (~0.25 RMS)
drive_gain  = 1.0 + drive * 0.12;
makeup      = 0.25 / ma.tanh(0.25 * drive_gain);
saturate(x) = ma.tanh(x * drive_gain) * makeup;

process(x) = x
    : fi.highpass(1, 95.0)
    : saturate
    : fi.svf.lp(freq, res)
    : fi.dcblocker
    : *(level);
```

See [docs/writing-effects.md](docs/writing-effects.md) for the complete authoring guide, hardware limits, custom 1-bit pedal icon instructions, and repository examples, and [docs/pedal-lib.md](docs/pedal-lib.md) for the `pedal.lib` helper reference. For deeper compiler internals, see [docs/static-analysis.md](docs/static-analysis.md), [docs/c674x-adaptation.md](docs/c674x-adaptation.md), and [docs/optimizations.md](docs/optimizations.md).

### Installing the CLI & Toolchain

#### 1. Install `faust2zd2` (Python 3.12+)

```bash
git clone --recurse-submodules https://github.com/nealstewart/faust2zd2.git
cd faust2zd2

# Standard CLI & library install
pip install -e .

# Or include dev tools (pytest, clang-format) and the local Studio server
pip install -e ".[server,dev]"
```

You can also install directly from GitHub (or via `pipx`):

```bash
pip install "git+https://github.com/nealstewart/faust2zd2.git"
```

#### 2. Install Faust (`faust` CLI)

Required for compiling `.dsp` files to C:

- **Linux (Debian/Ubuntu):** `sudo apt-get install faust`
- **macOS (Homebrew):** `brew install faust`
- **Windows (PowerShell — downloads & runs the official `grame-cncm/faust` `win64.exe` installer):**
  ```powershell
  $asset = (Invoke-RestMethod "https://api.github.com/repos/grame-cncm/faust/releases/latest").assets | Where-Object { $_.name -match "win64\.exe$" } | Select-Object -First 1
  Invoke-WebRequest $asset.browser_download_url -OutFile "$env:TEMP\$($asset.name)"
  Start-Process "$env:TEMP\$($asset.name)" -Wait
  ```
  Then add `C:\Program Files\Faust\bin` to your `PATH` and verify with `faust --version`.

#### 3. Set Up `stomphacks`

`faust2zd2` currently depends on [`nealstewart/stomphacks`](https://github.com/nealstewart/stomphacks) (`minimal-fixes` branch, with its `zoom-zt2` submodule initialized). If you didn't clone with `--recurse-submodules`, clone it as a sibling folder and point `STOMPHACKS_DIR` at it (or pass `--stomphacks-dir`):

```bash
git clone -b minimal-fixes --recurse-submodules https://github.com/nealstewart/stomphacks.git
export STOMPHACKS_DIR=/path/to/stomphacks
```

#### 4. Install TI C6000 CGT `8.5.0.LTS` (for `.ZD2` Hardware Builds)

Download **TI Code Generation Tools for C6000 `8.5.0.LTS`** from Texas Instruments and set `ZOOM_TI_CGT` to its install directory (or place it at `<stomphacks_dir>/.tools/ti-cgt-c6000_8.5.0.LTS`):

```bash
export ZOOM_TI_CGT=/path/to/ti-cgt-c6000_8.5.0.LTS
```

#### 5. Verify Your Setup

```bash
faust2zd2 --version
faust --version
faust2zd2 check fresh
```

### Compiling, Checking & Installing Effects

`faust2zd2` is organized into four command pillars — `build`, `check`, `web`, and `pedal` — with universal target resolution (bare slugs like `ex_drive`, effect dirs, `.dsp` files, `.ZD2` files, or `--all`, defaulting to `FAUST2ZD2_EFFECTS_DIR`, `./effects`, or `examples/`). See [docs/cli.md](docs/cli.md) for the full CLI reference.

```bash
# Build a .dsp or effect into .ZD2 + .ZIC
faust2zd2 build ex_drive
faust2zd2 build examples/ex_drive/ex_drive.dsp --no-benchmark

# Verify .ZD2 CRC32, round-trip, envelope, stock catalog, ZIC, and REPORT.md offline
faust2zd2 check ex_drive

# Native C-kernel audio check (finite, bounded, non-silent, wet != dry)
faust2zd2 check audio ex_drive ex_delay

# C674x VLIW cycle, memory-hierarchy & gain-staging benchmark (supports --json, --strict)
faust2zd2 check benchmark ex_drive
faust2zd2 check benchmark --all --json

# Native C-kernel signal calibration (Guitar / 808+909+303 profiles & --matrix knob grids)
faust2zd2 check calibrate --guitar --808 ex_drive ex_delay

# 1x-vs-8x oversampled chirp aliasing & 1x-vs-2x SR-drift checks
faust2zd2 check aliasing --heavy ex_drive

# Physical pedal operations (wrapping stomphacks/tools-pedal/)
faust2zd2 pedal ports
faust2zd2 pedal backup --out backup/
faust2zd2 pedal install ex_drive --dry-run
```

#### Python Library API

```python
from pathlib import Path
from faust2zd2 import builder, input_loader

spec = input_loader.load(Path("examples/ex_drive/ex_drive.dsp"), stomphacks_dir=Path("/path/to/stomphacks"))
for event in builder.build_steps(spec, run_benchmark=True):
    print(f"[{event.stage}] {event.status}: {event.message}")
    if event.result is not None:
        result = event.result

assert result.report_passed, result.report_summary
```

#### Running Tests & Keeping Generated Kernels Fresh

```bash
# Run unit and integration tests
pixi run test

# Verify committed gen/*.c kernels match .dsp + pedal.lib (same check CI runs)
faust2zd2 check fresh
faust2zd2 check fresh --stamp <slug>   # comment-only .dsp edit: re-stamp without rebuilding
```

The WebAssembly auditioner and CI compile the **committed** `gen/<slug>.c` kernels inside `examples/` (or your pack's `effects/`), not the `.dsp`. After editing a `.dsp` (or `pedal.lib`), rebuild the effect and commit `gen/` too. Generated kernels are normalized with `clang-format` (pinned in the `dev` extras; override with `CLANG_FORMAT`).

---

## 2. Running `faust2zd2` Studio Locally

If you prefer an interactive browser workbench alongside (or instead of) the CLI, run **`faust2zd2` Studio** locally. Studio guides you through a **5-step desktop workflow**:

1. **Draft & Audition** — Edit Faust `.dsp` code and hear live WebAssembly audio with interactive pedal knobs (`Ctrl+S` hot-swaps WASM).
2. **Test & Debug** — Run headroom, gain-staging, aliasing, and TI C674x VLIW DSP/memory checks.
3. **Package** — Edit synced `.dsp` metadata and draw your 48×32 1-bit pedal LCD icon with a live Zoom tile preview.
4. **Build** — Compile and verify signed `.ZD2` / `.ZIC` hardware modules with live milestone progress.
5. **Copy to Pedal** — Follow the integrated 4-gate safety checklist (Build → Safe Connect & Autosave OFF → Backup → Readback-Verified Install).

### Option A: With Podman or Docker (No Cloning Required)

Using [Podman](https://podman.io/) (or Docker) lets you run the full Studio with zero manual compiler setup — Faust, Zig, `stomphacks`, and the WebAssembly Auditioner are pre-bundled, and **TI C6000 CGT `8.5.0.LTS`** is automatically downloaded into a persistent local volume on first startup:

```bash
# Windows / macOS (uses Chrome/Edge Browser Web MIDI for pedal transfers):
podman run --rm -p 8000:8000 \
  -v zoom-ti-cgt:/opt/ti/c6000 \
  -v zoom-studio-backup:/app/backup \
  ghcr.io/nealstewart/faust2zd2:latest

# Linux (adds direct ALSA USB-MIDI passthrough via /dev/snd):
podman run --rm -p 8000:8000 \
  --device /dev/snd \
  -e STOMPHACKS_DIRECT_MIDI=1 \
  -v zoom-ti-cgt:/opt/ti/c6000 \
  -v zoom-studio-backup:/app/backup \
  ghcr.io/nealstewart/faust2zd2:latest
```

*(If you already cloned the repository and want to mount your local `./effects` and `./web` folders, you can also run `podman compose up`, or `podman compose --profile linux-midi up` on Linux.)*

### Option B: Directly on Your Host

If you already installed the CLI toolchain from Section 1 (with the `[server]` extra):

```bash
pip install -e ".[server]"
faust2zd2 web studio --open
```

*(You can also rebuild and serve the standalone WebAssembly Auditioner with `faust2zd2 build wasm` followed by `faust2zd2 web serve --open`.)*

### Opening Studio

Once running (via Podman or locally), open:
- **`faust2zd2` Studio (Desktop):** `http://localhost:8000/studio.html`
- **Web Auditioner:** `http://localhost:8000/`

> [!TIP]
> **Just want to listen or sketch in the browser without installing anything?**
> Try the hosted serverless previews on GitHub Pages: **[Live Web Auditioner (SDK Examples) →](https://nealstewart.github.io/faust2zd2/)** · **[Browser Faust Studio (Serverless) →](https://nealstewart.github.io/faust2zd2/studio.html)** · **[HvervEffects (60-Effect Pack) →](https://nealstewart.github.io/hverv_effects/)** (for `.ZD2` hardware builds and USB-MIDI pedal flashing, run Studio locally or use the CLI above).

---

## Included Examples (`examples/`)

`faust2zd2` ships with 4 reference stompbox effects that exercise 100% of `faust2zd2/lib/pedal.lib` and `pedal_config.lib` (verified by `tests/test_pedal_lib_coverage.py`):

- **`ex_drive`** — Overdrive with `pd_soft_clip`, `pd_soft_clip_adaa`, `pd_ema`, and `[curve:stock_vol]`.
- **`ex_chorus`** — Stereo chorus with `pd_lfo`, `pd_oscp`, `pd_triosc`, and `pd_fdelay2_n`.
- **`ex_delay`** — Tempo-synced stereo delay with `pd_delay_ms`, `pd_delay_samp`, `pd_delay_sync`, `pd_fdelay2_n`, and `pd_fsw_active` (`zd2_footswitch`).
- **`ex_phaser`** — Stereo phaser with `pd_lfo`, `pd_allpass1`, and `pd_allpass_chain`.

For the full 60-effect hardware-verified collection and its Zoom MS-70CDR+ test log, see [**`nealstewart/hverv_effects`**](https://github.com/nealstewart/hverv_effects).

---

## Trademarks & Affiliation

All product, hardware, and chip designations mentioned in documentation are the property of their respective owners. This project is an independent, clean-room DSP implementation with no affiliation with, sponsorship by, or endorsement from Zoom Corporation, GRAME, or any audio/hardware manufacturer.
