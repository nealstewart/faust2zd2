# zoom-faust-fx

> **[Try the Live WebAssembly Auditioner →](https://nealstewart.github.io/zoom-faust-fx/)** · **[Open Browser Faust Studio →](https://nealstewart.github.io/zoom-faust-fx/studio.html)**

> [!WARNING]
> **Experimental software — use at your own risk.** This project compiles and loads unofficial bare-metal DSP binaries onto physical Zoom MultiStomp Plus pedals. Not all generated effects or compiler paths have been exhaustively validated on hardware, and bugs could crash, freeze, or otherwise affect your pedal. Always back up your pedal first (see `vendor/stomphacks/SAFETY.md`) and use this project strictly at your own risk.

First and foremost, a huge thank you to **thammer** for all the hard work that went into building [stomphacks](https://github.com/thammer/stomphacks). Reverse-engineering the Zoom MultiStomp Plus binary format, documenting the bare-metal TI TMS320C674x ABI and safety invariants, and creating the end-to-end `.ZD2` build, verification, and pedal-backup toolchain laid the entire foundation that makes custom effects on these pedals possible. This project consumes `stomphacks` directly as a Git submodule (`vendor/stomphacks`) and builds on top of that foundation.

> [!NOTE]
> **Fork dependency:** `zoom-faust-fx` currently depends on [nealstewart/stomphacks](https://github.com/nealstewart/stomphacks) (branch `minimal-fixes`) for some fixes not yet in upstream `thammer/stomphacks`. Point `STOMPHACKS_DIR` (or `--stomphacks-dir`) at a checkout of that fork.

The goal of **zoom-faust-fx** is to let you write custom audio effects for the Zoom **MS-70CDR+** (and compatible MS Plus pedals) in **[Faust](https://faust.grame.fr/)** (`.dsp`) instead of hand-writing bare-metal C674x C. It provides a Faust-to-ZD2 compiler (`tools/faust2zd2.py`) that enforces the pedal's real-time, call-free, and memory-budget constraints (including external SDRAM delay lines at `instance[3]`), pairs each effect with a custom 1-bit pixel-art pedal icon (`tools/pixel_icons.py`), and includes a local C test harness, C674x cycle/memory benchmarks, and a WebAssembly browser auditioner (`web/`) so you can design and test effects before ever loading them onto hardware.

---

## Defining a Zoom Faust Effect

A Zoom Faust effect is a single `.dsp` file (typically placed in `effects/<slug>/<slug>.dsp`) made up of three parts:

1. **`declare` metadata headers** — describe the `.ZD2` container, unique 32-bit effect ID, pedal display label, 2-character badge, and estimated DSP load.
2. **Faust UI controls (`hslider`, `nentry`, `checkbox`)** — automatically map to pedal knobs and `manifest.json` entries. Bracket tags control the knob order (`[1]`, `[2]`, …), display units (`[unit:Hz]`), built-in curves (`[curve:stock_vol]`), and help text (`[tooltip:...]`). Pipe knobs through `si.smoo` for click-free smoothing.
3. **The `process` DSP expression** — standard `stdfaust.lib` primitives (plus optional Zoom-tuned helpers from `import("pedal.lib");`), either mono (`process(x) = ...`, auto-expanded to stereo) or stereo (`process(l, r) = ...`).

### Minimal Example (`effects/warmflt/warmflt.dsp`)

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
level = hslider("Level[4][curve:stock_vol][tooltip:Output level (80 is unity).]", 80, 0, 100, 1) : si.smoo;

// Unity-calibrated saturation for the MS Plus nominal bus (~0.25 RMS)
drive_gain  = 1.0 + drive * 0.12;
makeup      = 0.25 / ma.tanh(0.25 * drive_gain);
saturate(x) = ma.tanh(x * drive_gain) * makeup;

process(x) = x
    : fi.highpass(1, 95.0)
    : saturate
    : fi.svf_lp(freq, res)
    : fi.dcblocker
    : *(level);
```

### Optional Custom Pedal Icon (Image or `icon.py`)

Zoom MS Plus `.ZIC` icon files contain **two 1-bit monochrome frames** (black ink on white LCD):

| Frame | Size | Where it is shown |
|---|---|---|
| Browser tile | **`72 × 97` px** | Pedal effect browser, `.ZD2` container `ICON` section, and WebAssembly auditioner |
| Edit view | **`102 × 128` px** | Pedal parameter edit screen |

You can provide a custom icon beside your `.dsp` file in any of three ways (checked in priority order):

1. **Size-specific images** — `icon_72x97.png` and/or `icon_102x128.png` (also `.bmp`, `.gif`, `.webp`, `.jpg`) for pixel-exact art at each resolution.
2. **Single image** — `icon.png` (recommended `102 × 128` px or `72 × 97` px; transparent pixels composite onto white, and any other size is automatically resized and thresholded to 1-bit monochrome).
3. **Programmatic `icon.py`** — define `draw_art(d, box, sc)` to draw inside the stompbox window (with enclosure, footswitch, and label drawn automatically), or `render_icon(manifest, size)` for full canvas control:

```python
from pixel_icons import INK, draw_knob, scale

def draw_art(d, box, sc):
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    draw_knob(d, cx, cy, min(x1 - x0, y1 - y0) // 3, angle_deg=-45)
```

If none of these are present, a default stompbox icon is generated automatically.

---

## Installation

### 1. Install `zoom-faust-fx` (Python 3.12+)

Clone the repository and install the package (add `[server]` to include FastAPI/Uvicorn for the local **Zoom Faust FX Studio** server, or `[dev]` for `pytest` and `clang-format`):

```bash
git clone --recurse-submodules https://github.com/nealstewart/zoom-faust-fx.git
cd zoom-faust-fx

# Standard CLI & library install
pip install -e .

# Or include the local Studio IDE server + dev tools
pip install -e ".[server,dev]"
```

You can also install directly from GitHub (or via `pipx`):

```bash
pip install "git+https://github.com/nealstewart/zoom-faust-fx.git"
```

### 2. Install Faust (`faust` CLI)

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

### 3. Set Up `stomphacks`

`zoom-faust-fx` uses [`nealstewart/stomphacks`](https://github.com/nealstewart/stomphacks) (`minimal-fixes` branch, with its `zoom-zt2` submodule initialized). If you didn't initialize `vendor/stomphacks`, clone it as a sibling folder and point `STOMPHACKS_DIR` at it (or pass `--stomphacks-dir`):

```bash
git clone -b minimal-fixes --recurse-submodules https://github.com/nealstewart/stomphacks.git
export STOMPHACKS_DIR=/path/to/stomphacks
```

### 4. Install TI C6000 CGT `8.5.0.LTS` (for `.ZD2` Hardware Builds)

Download **TI Code Generation Tools for C6000 `8.5.0.LTS`** from Texas Instruments and set `ZOOM_TI_CGT` to its install directory (or place it at `<stomphacks_dir>/.tools/ti-cgt-c6000_8.5.0.LTS`):

```bash
export ZOOM_TI_CGT=/path/to/ti-cgt-c6000_8.5.0.LTS
```

### 5. Verify Your Setup

```bash
zoom-faust-fx --version
faust --version
zoom-faust-fx check fresh
```

*(Optional: **Podman** can run the containerized `linux/amd64` Studio server via `podman compose up`.)*

---

## Compiling & Testing (`zoom-faust-fx` CLI & Library)

`zoom-faust-fx` is organized into four command pillars — `build`, `check`, `web`, and `pedal` — with universal target resolution (bare slugs like `svfflt`, effect dirs, `.dsp` files, `.ZD2` files, or `--all`) and backwards-compatible root shortcuts (`benchmark`, `calibrate`, `aliasing`, `install`, `studio`). See [docs/cli.md](docs/cli.md) for the complete CLI reference.

### 1. Build a `.dsp` or Effect into `.ZD2` + `.ZIC` (or WASM)

```bash
# Build by slug, effect directory, or .dsp path (shorthand for `build zd2`)
zoom-faust-fx build svfflt
zoom-faust-fx build effects/svfflt/svfflt.dsp --no-benchmark

# Compile all committed kernels into the WebAssembly Auditioner catalog
zoom-faust-fx build wasm
```

### 2. Verify, Benchmark, Calibrate, Check Aliasing & Install Safely

```bash
# Verify .ZD2 CRC32, round-trip, envelope, stock catalog, ZIC, and REPORT.md offline
zoom-faust-fx check svfflt

# Verify committed gen/*.c kernels match .dsp + pedal.lib (or --stamp comment-only edits)
zoom-faust-fx check fresh
zoom-faust-fx check fresh --stamp <slug>

# C674x VLIW cycle, memory-hierarchy & gain-staging benchmark (supports --json, --strict)
zoom-faust-fx check benchmark svfflt
zoom-faust-fx check benchmark --all --json

# Native C-kernel signal calibration (Guitar / 808+909+303 profiles & --matrix knob grids)
zoom-faust-fx check calibrate --guitar --808 rotgnaw luxtape
zoom-faust-fx check calibrate --all --no-aliasing

# 1x-vs-8x oversampled chirp aliasing & 1x-vs-2x SR-drift checks
zoom-faust-fx check aliasing --heavy rotgnaw
zoom-faust-fx check aliasing --heavy --min-intentional-alias -40

# Physical pedal operations (wrapping stomphacks/tools-pedal/)
zoom-faust-fx pedal ports
zoom-faust-fx pedal backup --out backup/
zoom-faust-fx pedal install svfflt --dry-run
```

### 3. Python Library API

```python
from pathlib import Path
from zoom_faust_fx import benchmark, builder, input_loader

spec = input_loader.load(Path("effects/svfflt/svfflt.dsp"), stomphacks_dir=Path("/path/to/stomphacks"))
for event in builder.build_steps(spec, run_benchmark=True):
    print(f"[{event.stage}] {event.status}: {event.message}")
    if event.result is not None:
        result = event.result

assert result.report_passed, result.report_summary
```

### 4. Tests & Local Web Surfaces

```bash
# Run unit and integration tests
pixi run test

# Build WASM catalog & serve the WebAssembly Pedalboard Auditioner (http://127.0.0.1:8765/)
zoom-faust-fx build wasm
zoom-faust-fx web serve --open

# Launch the local FastAPI Zoom Faust FX Studio IDE (http://127.0.0.1:8000/studio.html)
zoom-faust-fx web studio --open
```

### 5. Commit Regenerated Kernels

The live auditioner and CI compile the **committed** `effects/<slug>/gen/<slug>.c`, not the `.dsp`. After editing a `.dsp` (or `pedal.lib`), rebuild the effect and commit `gen/` too. Each build stamps a `source_sha256` fingerprint of the `.dsp` + `pedal.lib` inputs into `gen/manifest.json`, and CI (`.github/workflows/check-gen.yml`, also gating the Pages deploy) fails when it no longer matches:

```bash
zoom-faust-fx check fresh                  # same check CI runs
zoom-faust-fx check fresh --stamp <slug>   # comment-only .dsp edit: re-stamp without rebuilding
```

Generated kernels are normalized with `clang-format` (pinned in the `dev` extras; override the binary with `CLANG_FORMAT`). Without it, builds still succeed but print a warning.

---

## Tested Effects

Hardware verification on a Zoom MS-70CDR+ (firmware `1.20`) across all `37` effects in `zoom-faust-fx` (automated SysEx + LiveTrak L6 audio-loopback QA covering harmonic/sine sweeps, transient drum patterns, all mode selectors/knobs, and bypass checks). See [effects.md](effects.md) for the full categorized catalog and [docs/hardware-testing-checklist.md](docs/hardware-testing-checklist.md) for the per-effect test log.

- **Verified working on hardware (`37/37`):** `superchp`, `burrowdly`, `busglue`, `bussat`, `cdskip`, `datdesk`, `deskdrv`, `disruptor`, `firecho`, `gnaw`, `graindly`, `uknow`, `luxadly`, `luxhall`, `luxtape`, `dreamvb`, `octring`, `rackptch`, `pcm8csh`, `pcm8dly`, `pcm8chp`, `ringvrb`, `sunnyens`, `popwg`, `stutrtch`, `svfflt`, `swedsaw`, `orchchr`, `tzflng`, `vocalfe`, `wavefold`, `wtdelay`, `playchr`, `playdly`, `playvrb`, `playchp`, `megachp`
- **Not yet tested on device:** `baddesk`, `luxtdly`, `rotsaw`, `rotgnaw` *(compiled & verified in C674x/WASM/native harnesses; pending physical MS-70CDR+ hardware QA)*

---

## Trademarks & Affiliation

All product, hardware, and chip designations mentioned in documentation are the property of their respective owners. This project is an independent, clean-room DSP implementation with no affiliation with, sponsorship by, or endorsement from Zoom Corporation, GRAME, or any audio/hardware manufacturer.
