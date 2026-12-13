# Write Faust Effects for Zoom MS Plus

This guide gives the rules and procedures to write custom Faust DSP effects for Zoom MS Plus pedals. For more details about how `zoom-faust-fx` adapts Faust-compiled C99 to C674x, look in [docs/static-analysis.md](static-analysis.md), [docs/c674x-adaptation.md](c674x-adaptation.md), and [docs/optimizations.md](optimizations.md).

---

## 1. Create the Effect Folder

Create one folder for each effect under `effects/`:

```text
effects/<slug>/
  <slug>.dsp          # Faust source file (required)
  icon.png            # Optional custom 1-bit icon (or icon_72x97.png / icon_102x128.png / icon.py)
  gen/                # Generated C kernel and manifest.json (committed to Git)
```

Use lowercase letters and digits for `<slug>`. Keep `<slug>` to 8 characters or fewer when possible.

---

## 2. Add `declare` Metadata Headers

Put metadata headers at the top of `<slug>.dsp`. The compiler reads these headers to build `gen/manifest.json` and the `.ZD2` container.

| Header | Required | Example | Purpose |
|---|---|---|---|
| `name` | Yes | `"WarmFlt"` | Short effect name (maximum 12 characters). |
| `zd2_filename` | Yes | `"XXWRMFLT"` | 8-character uppercase module filename that starts with `XX`. |
| `zd2_id` | Yes | `"07001990"` | Unique 8-digit hex effect ID in the `0700xxxx` DIY range. |
| `version` | Recommended | `"1.00"` | Version string (maximum 6 characters). |
| `zd2_display` | Recommended | `"WARM FLT"` | Label shown on the pedal display. |
| `zd2_badge` | Recommended | `"WF"` | 2-character icon badge. |
| `description` | Recommended | `"Warm saturator and LPF."` | Short description for `manifest.json` and the Auditioner. |
| `zd2_dspload` | Optional | `"8"` | Estimated DSP load out of 270. `zoom-faust-fx build` updates this value. |
| `zd2_intentional_aliasing` | Optional | `"true"` | Marks lo-fi, bitcrusher, or vintage-DAC effects that alias by design. |

---

## 3. Define Pedal Controls

Each effect must define `1` to `10` Faust UI controls (`hslider`, `nentry`, or `checkbox`). The `.ZD2` scaffold rejects effects with `0` controls or more than `10` controls.

Use bracket tags inside the control label to configure each knob:

| Tag | Example | Purpose |
|---|---|---|
| `[1]` .. `[10]` | `hslider("Drive[1]", 40, 0, 100, 1)` | Sets the pedal knob order (1-indexed). |
| `[unit:...]` | `hslider("Freq[2][unit:Hz]", 1400, 180, 7500, 1)` | Sets the display unit (`Hz`, `ms`, `%`, `dB`). |
| `[curve:stock_vol]` | `hslider("Level[4][curve:stock_vol]", 80, 0, 100, 1)` | Uses the Zoom output volume curve (`80` = unity gain `1.0`). |
| `[tooltip:...]` | `hslider("Res[3][tooltip:Filter Q (0.7..10).]", 3.0, 0.7, 10.0, 0.1)` | Adds help text to `manifest.json` and the Auditioner. |
| `[style:menu{...}]` | `nentry("Mode[1][style:menu{'LP':0;'BP':1;'HP':2}]", 0, 0, 2, 1)` | Creates a discrete selector with named options. |

Smooth every continuous knob with `: si.smoo` to prevent clicks during parameter changes.

---

## 4. Follow Hardware Rules and Limits

Zoom MS Plus pedals run bare-metal TI TMS320C674x DSP code at `44100 Hz` in `16`-sample blocks. Follow these rules so your effect compiles and passes safety checks:

1. Import only `stdfaust.lib`, `pedal.lib` ([effects/pedal.lib](../effects/pedal.lib)), and an optional local `helpers.lib` in the same effect folder.
2. Write `process(x) = ...;` for mono effects (expanded to stereo) or `process(l, r) = ..., ...;` for stereo effects.
3. Calibrate unity gain near the `0.25 RMS` nominal pedal bus level.
4. Add `fi.dcblocker` after asymmetric saturation or waveshaper stages.
5. Use power-of-two buffer sizes (`512`, `1024`, `2048`, `4096`, `8192`, `16384`, `32768`) for `de.delay` and `de.fdelay`. Non-power-of-two sizes emit integer modulo calls (`CALLP`) that fail verification.
6. Keep fast state (`instance[2]`) at or below `188` bytes and external SDRAM (`instance[3]`) at or below `529,200` bytes.
7. Do not use `hbargraph` or `vbargraph`. Use `ffunction` only inside a local `helpers.lib` file paired with `helpers.h` (see Section 6).
8. Do not use blocked modules (`pm.*`, `ho.*`, `sy.*`, `dx.*`, `wd.*`, `wa.*`, `ve.klonCentaur`, `re.stereo_freeverb`, `re.zita_rev1_stereo`, `re.jpverb`). Use `re.dattorro_rev`, `re.jcrev`, or `pd_freeverb` from `pedal.lib`.
9. Use `pedal.lib` LFO helpers instead of standard `os.*` oscillators for modulation LFOs (see Section 5).

---

## 5. Use `pedal.lib` Helpers

Import `pedal.lib` ([effects/pedal.lib](../effects/pedal.lib)) alongside `stdfaust.lib` (see [docs/pedal-lib.md](pedal-lib.md) for the complete 41-function API reference):

```faust
import("stdfaust.lib");
import("pedal.lib");
```

**Why use `pedal.lib` instead of writing everything from `stdfaust.lib`?**
- **Portable + hardware-native**: [effects/pedal.lib](../effects/pedal.lib) is pure standard Faust, so your `.dsp` still compiles in desktop Faust and browser Studio. During C674x builds, [faust_bridge.py](../zoom_faust_fx/faust_bridge.py) shadows it with [lib_c674x/pedal.lib](../zoom_faust_fx/lib_c674x/pedal.lib) to hook into Zoom MS Plus hardware features (Q31 LFO Loop 1, live Tap Tempo BPM, and footswitch/bypass state) that standard Faust cannot express.
- **Built for C674x limits**: Helpers are division-free, branchless, calibrated for the `0.25 RMS` pedal bus, and sized to fit the `188 B` fast-state and `529 KB` SDRAM budgets.
- **Automatic aliasing & `SR_DRIFT` checks**: Using the `pedal.lib` time, delay, and runtime helpers (`pd_ms2samp`, `pd_time_sync*`, `pd_delay`/`pd_fdelay*`, `pd_freeverb`, `pd_bbd_attack_st`, `pd_fsw_active`) lets `zoom-faust-fx check aliasing` automatically scale sample rates, widen buffers, and stomp momentary loopers at `2x` and `8x` sample rates (see [docs/pedal-lib.md](pedal-lib.md)).

| Category | Helpers | Why Use Them |
|---|---|---|
| Q31 LFOs | `pd_osc`, `pd_osccos`, `pd_oscp`, `pd_quadosc`, `pd_triosc`, `pd_osc_spread`, `pd_quad4`, `pd_lf_saw*`, `pd_lf_triangle*`, `pd_lf_squarewave*`, `pd_lf_sh` | Lower into the Q31 Loop 1 pre-pass (zero wavetable SDRAM, shared phase accumulators, hardware `ctx[9..10]` tempo ramp for `lfo_sync`). Standard `os.*` oscillators stay in the main float loop. |
| Pedal runtime & sync | `pd_bpm`, `pd_bpm_ms`, `pd_time_sync_ms`, `pd_time_sync32_ms`, `pd_lfo_sync_hz`, `pd_fsw_active`, `pd_is_unlatch` | Read live pedal BPM, implement single-knob ms + note-subdivision sync, and support trailing bypass or momentary footswitch modes. |
| Saturators & quantizers | `pd_soft_clip`, `pd_soft_clip_adaa`, `pd_quant12`, `pd_sat16` | Division-free, branchless saturation and 1st-order ADAA calibrated for the `0.25 RMS` pedal bus. |
| Filters & oversampling | `pd_ema`, `pd_allpass1`, `pd_decim4_butter`, `pd_bbd_attack_st`, `pd_tukey20` | Zero-division filters, 4x Butterworth TPT decimation, BBD transient softening, and branchless grain windowing. |
| SDRAM delays & reverb | `pd_delay`, `pd_fdelay1`–`pd_fdelay3`, `pd_freeverb` | Pre-sized 4096-sample power-of-two SDRAM ring buffers (with shared-signal buffer reuse) and a Zoom-budget stereo reverb replacing blocked `re.stereo_freeverb`. |

---

## 6. Write Inline C Helpers (`helpers.h` and `helpers.lib`, Optional)

Use `helpers.h` and `helpers.lib` in the effect folder when part of your DSP needs hand-tuned C674x math, tight oversampling, or custom stateful cores. `zoom-faust-fx build` inlines `helpers.h` directly into `gen/<slug>.c` and tracks both files in `source_sha256`.

1. **Write `effects/<slug>/helpers.h`**:
   - Mark every function `static inline` and add `#pragma FUNC_ALWAYS_INLINE(<fn>)` under `#ifdef __TI_COMPILER_VERSION__` so TI `cl6x` emits zero `CALLP` instructions.
   - For stateful helpers, define `SH_EXTRA_STATE_WORDS`, `sh_extra_state_t`, `sh_extra_state_init`, and `sh_extra_state_scrub`, and pass `&pstate->extra` via a wrapper macro so persistent state lives safely inside `instance[2]`.
2. **Bind in `effects/<slug>/helpers.lib`**: Declare each C function or macro with `ffunction(...)`.
3. **Import in `effects/<slug>/<slug>.dsp`**: Add `import("helpers.lib");` and call the helper in `process`.

Examples in the repository:
- **Stateless C helper**: [effects/gnaw/helpers.h](../effects/gnaw/helpers.h) · [helpers.lib](../effects/gnaw/helpers.lib)
- **Stateful C helper (`sh_extra_state_t`)**: [effects/svfflt/helpers.h](../effects/svfflt/helpers.h) · [helpers.lib](../effects/svfflt/helpers.lib)

> [!NOTE]
> Effects that use `helpers.h` compile with `zoom-faust-fx build` (native C674x and WebAssembly Auditioner), but not in browser-only serverless Studio because `helpers.h` requires the C compiler.

---

## 7. Add a Custom Pedal Icon (Optional)

Zoom MS Plus `.ZIC` icon files contain two 1-bit monochrome frames (black ink on white LCD):

| Frame | Size | Location |
|---|---|---|
| Browser tile | `72 × 97` px | Pedal effect browser, `.ZD2` container `ICON` section, and WebAssembly Auditioner. |
| Edit view | `102 × 128` px | Pedal parameter edit screen. |

> [!NOTE]
> The MS-70CDR+ OS draws 4 system knobs over the top area of each tile (`y = 2..35` on `72 × 97`). Place your artwork in the lower safe box (`x = 7..64`, `y = 51..90` on `72 × 97`).

Provide a custom icon beside `<slug>.dsp` in one of three ways (checked in priority order):

1. **Size-specific images**: Add `icon_72x97.png` and/or `icon_102x128.png` (`.bmp`, `.gif`, `.webp`, and `.jpg` also work) for exact pixel control.
2. **Single image**: Add `icon.png` (recommended `102 × 128` px or `72 × 97` px). The builder composites transparency onto white, resizes the image, and converts it to 1-bit monochrome.
3. **Programmatic `icon.py`**: Define `draw_art(d, box, sc)` to draw inside the lower stompbox window, or define `render_icon(manifest, size)` for full canvas control:

```python
from pixel_icons import INK, draw_knob, scale

def draw_art(d, box, sc):
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    draw_knob(d, cx, cy, min(x1 - x0, y1 - y0) // 3, angle_deg=-45)
```

If you provide no custom icon, the builder generates a default stompbox icon automatically. You can also draw and export `72 × 97` and `102 × 128` PNG icons in **Zoom Faust FX Studio** (Step 3).

---

## 8. Study Repository Examples

Start from the simplest verified effects in `effects/`:

| Pattern | Example File | Highlights |
|---|---|---|
| Minimal pure-Faust stereo FX | [effects/vocalfe/vocalfe.dsp](../effects/vocalfe/vocalfe.dsp) | 88-line pure Faust stereo chain (HPF, gate, de-esser, soft clip). |
| Flanger + custom icon | [effects/tzflng/tzflng.dsp](../effects/tzflng/tzflng.dsp) · [icon.py](../effects/tzflng/icon.py) | 87-line pure Faust flanger with SDRAM delays and a programmatic 1-bit icon. |
| Mode selector + `pedal.lib` LFOs | [effects/playchr/playchr.dsp](../effects/playchr/playchr.dsp) | 104-line stereo chorus using `[style:menu{...}]` and `pd_*` LFO helpers. |
| Tempo-synced delay | [effects/playdly/playdly.dsp](../effects/playdly/playdly.dsp) | Power-of-two SDRAM delay buffers and tempo sync. |
| Stereo reverb | [effects/luxhall/luxhall.dsp](../effects/luxhall/luxhall.dsp) | Stereo reverb tank tuned for the MS Plus DSP budget. |
| Intentional aliasing | [effects/datdesk/datdesk.dsp](../effects/datdesk/datdesk.dsp) · [cdskip.dsp](../effects/cdskip/cdskip.dsp) | Uses `declare zd2_intentional_aliasing "true";`. |
| Shared DSP helpers | [effects/pedal.lib](../effects/pedal.lib) · [docs/pedal-lib.md](pedal-lib.md) | Zoom-tuned filters, Q31 LFOs, delays, and `pd_freeverb`. |

---

## 9. Calibrate Gain Staging and Check Aliasing

After you build `gen/<slug>.c`, run the native host checks before loading the effect onto a pedal (see [docs/cli.md](cli.md) for all flags and status definitions):

- **Signal calibration (`zoom-faust-fx check calibrate --guitar --808 <slug>`)**: Runs guitar and 808/909/303 sweeps (add `--matrix` for knob-interaction grids) to check unity gain at `0.25 RMS`, headroom, DC offset, and voicing.
- **Aliasing and sample-rate invariance (`zoom-faust-fx check aliasing --heavy <slug>`)**: Checks 1x-vs-8x chirp aliasing and 1x-vs-2x `SR_DRIFT`.
  - If a clean effect reports `WARN` or `ALIAS`, add oversampling or ADAA (`pd_soft_clip_adaa` or `helpers.h`), or set `declare zd2_intentional_aliasing "true";` if aliasing is by design.
  - If it reports `SR_DRIFT`, replace hardcoded `44100` constants with `ma.SR`-derived expressions.

> [!NOTE]
> Use `pedal.lib` helpers for sample-rate-based calculations (`pd_ms2samp`, `pd_time_sync*`, `pd_delay`/`pd_fdelay*`, `pd_freeverb`, `pd_bbd_attack_st`). `check aliasing` runs your `.dsp` at `2x` and `8x` sample rates and automatically scales `pedal.lib` buffers and coefficients at test time (see [docs/pedal-lib.md](pedal-lib.md)).

---

## 10. Procedure: Build, Test, and Commit an Effect

1. Build the effect into `gen/`, `.ZD2`, `.ZIC`, and `REPORT.md`:
   ```bash
   zoom-faust-fx build <slug>
   ```
2. Verify `.ZD2` integrity and safety offline:
   ```bash
   zoom-faust-fx check <slug>
   ```
3. Measure C674x cycles, gain staging, voicing, and aliasing:
   ```bash
   zoom-faust-fx check benchmark <slug>
   zoom-faust-fx check calibrate --guitar --808 <slug>
   zoom-faust-fx check aliasing --heavy <slug>
   ```
4. Audition the effect in the browser:
   ```bash
   zoom-faust-fx build wasm
   zoom-faust-fx web serve --open
   ```
5. Verify that committed `gen/` kernels match the `.dsp` source:
   ```bash
   zoom-faust-fx check fresh
   ```
6. Commit both `effects/<slug>/<slug>.dsp` and `effects/<slug>/gen/`.
7. Test installation onto a backed-up pedal with `--dry-run` before you write to hardware:
   ```bash
   zoom-faust-fx pedal install <slug> --dry-run
   ```
