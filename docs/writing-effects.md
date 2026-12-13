# Write Faust Effects for Zoom MS Plus

This guide gives the rules and procedures to write custom Faust DSP effects for Zoom MS Plus pedals.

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

1. Import only `stdfaust.lib` and optionally `pedal.lib` ([effects/pedal.lib](../effects/pedal.lib)).
2. Write `process(x) = ...;` for mono effects (expanded to stereo) or `process(l, r) = ..., ...;` for stereo effects.
3. Calibrate unity gain near the `0.25 RMS` nominal pedal bus level.
4. Add `fi.dcblocker` after asymmetric saturation or waveshaper stages.
5. Use power-of-two buffer sizes (`512`, `1024`, `2048`, `4096`, `8192`, `16384`, `32768`) for `de.delay` and `de.fdelay`. Non-power-of-two sizes emit integer modulo calls (`CALLP`) that fail verification.
6. Keep fast state (`instance[2]`) at or below `188` bytes and external SDRAM (`instance[3]`) at or below `529,200` bytes.
7. Do not use `hbargraph`, `vbargraph`, or raw C FFI (`ffunction`, `fvariable`, `fconstant`).
8. Do not use blocked modules (`pm.*`, `ho.*`, `sy.*`, `dx.*`, `wd.*`, `wa.*`, `ve.klonCentaur`, `re.stereo_freeverb`, `re.zita_rev1_stereo`, `re.jpverb`). Use `re.dattorro_rev`, `re.jcrev`, or `pd_freeverb` from `pedal.lib`.

---

## 5. Add a Custom Pedal Icon (Optional)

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

## 6. Study Repository Examples

Use these verified effects in `effects/` as references:

| Pattern | Example File | Highlights |
|---|---|---|
| Resonant filter | [effects/svfflt/svfflt.dsp](../effects/svfflt/svfflt.dsp) | Compact SVF filter with clean knob mapping. |
| Stereo tape saturator | [effects/luxtape/luxtape.dsp](../effects/luxtape/luxtape.dsp) | Multi-mode selector (`[style:menu{...}]`), saturation, and `[curve:stock_vol]`. |
| Tempo-synced delay | [effects/playdly/playdly.dsp](../effects/playdly/playdly.dsp) | Power-of-two SDRAM delay buffers and tempo sync. |
| Stereo reverb | [effects/luxhall/luxhall.dsp](../effects/luxhall/luxhall.dsp) | Stereo reverb tank tuned for the MS Plus DSP budget. |
| Flanger + custom icon | [effects/tzflng/tzflng.dsp](../effects/tzflng/tzflng.dsp) · [icon.py](../effects/tzflng/icon.py) | Through-zero flanger with a programmatic 1-bit icon. |
| Intentional aliasing | [effects/datdesk/datdesk.dsp](../effects/datdesk/datdesk.dsp) · [cdskip.dsp](../effects/cdskip/cdskip.dsp) | Uses `declare zd2_intentional_aliasing "true";`. |
| Shared DSP helpers | [effects/pedal.lib](../effects/pedal.lib) | Zoom-tuned filters, oscillators, delays, and `pd_freeverb`. |

---

## 7. Procedure: Build, Test, and Commit an Effect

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
